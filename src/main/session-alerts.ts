// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Alerts: a session that needs you, or finishes a turn, while nobody looks at it.
//
// Main follows what the CLIs report (the same events the window and the phones
// get) and decides here, once, whether to say it: a system notification on this
// computer (desktop-notifications.js), and a `session-alert` event that paired
// phones turn into notifications of their own. An alert stands until its
// session is looked at, answered or gone; `session-alert-cleared` then takes
// the notifications back.

import { fieldsOf } from '../common/unknown-values';

// A turn's end waits a moment: a blocked CLI goes idle just before it says what
// it asks, and a CLI between two steps goes idle and busy again.
export const FINISHED_DELAY_MS = 1500;
// A question can be said twice at once (the title, then a notification): the
// words of the last one count.
export const ATTENTION_DELAY_MS = 500;

const FINISHED_BODY = 'Finished and is waiting for you';
const ATTENTION_BODY = 'Needs your input';

const baseName = (filePath: unknown): string | undefined => String(filePath || '').split(/[\\/]/).pop();

export interface SessionAlert {
  sessionId: string;
  kind: 'attention' | 'finished';
  body: string;
  diffId?: string;
  title?: string;
  at?: number;
}

/** An alert as it is said: with the session's name, and when. */
export type SaidAlert = SessionAlert & { title: string; at: number };

type Timer = ReturnType<typeof setTimeout>;

export interface SessionAlertsDeps {
  emit: (channel: string, ...args: unknown[]) => void;
  titleOf: (sessionId: string) => string | null | undefined;
  isLooking: (sessionId: string) => boolean;
  onPhone: (sessionId: string) => boolean;
  show: (alert: SaidAlert) => void;
  close: (sessionId: string) => void;
  wanted?: (kind: SessionAlert['kind']) => boolean;
  record?: (alert: SaidAlert) => void;
  seen?: (sessionId: string) => void;
  unreadSessions?: () => string[];
  now?: () => number;
  setTimer?: (callback: () => void, ms: number) => Timer;
  clearTimer?: (timer: Timer) => void;
}

/** What the window marks (session-notices.js). */
interface NoticeMarks {
  ready?: Iterable<string>;
  attention?: Iterable<string>;
}

interface AlertState {
  busy: boolean;
  /** Its CLI has ended. */
  over: boolean;
  said: boolean;
  pending: { alert: SessionAlert; timer: Timer } | null;
  alert: SaidAlert | null;
}

const latest = (state: AlertState): SessionAlert | null | undefined => state.pending?.alert || state.alert;

/** Whether what is said of a session is a question of its CLI, and not a change to review. */
function isQuestion(state: AlertState | undefined): boolean {
  const alert = state && latest(state);
  return alert?.kind === 'attention' && !alert.diffId;
}

/** What the router below tells: each with the session's id first. */
interface AlertEvents {
  busyChanged: (id: string, busy: boolean) => void;
  attention: (id: string, body: string, diffId?: string) => void;
  finished: (id: string) => void;
  answered: (id: string) => void;
  diffGone: (id: string, diffId?: string) => void;
  exited: (id: string) => void;
  rekey: (id: string, newId: unknown) => void;
}

/** The words or the id an event carries, none when it carries none. */
const textOf = (value: unknown, text = String(value)): string | undefined => (value ? text : undefined);

/** The app's events as what they mean for the alerts. */
function createRouter(on: AlertEvents) {
  const toNotification = (id: string, args: unknown[]): void => {
    if (args[2] === 'attention') on.attention(id, textOf(args[1]) ?? ATTENTION_BODY);
    else if (args[2] === 'idle') on.finished(id);
    else if (args[2] === 'answered') on.answered(id);
  };
  const routes = new Map<string, (id: string, args: unknown[]) => void>([
    ['cli-busy-state', (id, args) => { on.busyChanged(id, !!args[1]); }],
    ['terminal-notification', toNotification],
    ['mcp-open-diff', (id, args) => {
      on.attention(id, `Wants to change ${baseName(fieldsOf(args[2]).oldFilePath) || 'a file'}`, textOf(args[1]));
    }],
    ['mcp-close-tab', (id, args) => { on.diffGone(id, textOf(args[1])); }],
    ['mcp-diff-resolved', (id, args) => { on.diffGone(id, textOf(args[1])); }],
    ['mcp-close-all-diffs', (id) => { on.diffGone(id); }],
    ['process-exited', (id) => { on.exited(id); }],
    ['session-detected', (id, args) => { on.rekey(id, args[1]); }],
    ['session-forked', (id, args) => { on.rekey(id, args[1]); }],
  ]);
  return function eventSink(channel: string, args: unknown[]): void {
    const [id] = args;
    if (typeof id === 'string' && id) routes.get(channel)?.(id, args);
  };
}

/** The window's marks (session-notices.js), followed: `gone` gets each one that is there no more. */
function createMarksFollower(gone: (id: string) => void) {
  // The sessions the window marks as unread or needing you.
  let marked = new Set<string>();
  return function noticesChanged(notices?: NoticeMarks | null): void {
    const next = new Set([...(notices?.ready || []), ...(notices?.attention || [])]);
    for (const id of marked) if (!next.has(id)) gone(id);
    marked = next;
  };
}

/**
 * deps, all required but the notification centre's, the clock and the timers:
 *   emit(channel, ...args)  broadcast.js
 *   titleOf(sessionId)      the session's name, or '' when it has none
 *   isLooking(sessionId)    someone has it in front on this computer
 *   onPhone(sessionId)      a paired phone has it on screen
 *   show(alert)             the computer's notification
 *   close(sessionId)        takes that notification back
 *   wanted(kind)            the user wants this kind of alert (Settings)
 *   record(alert)           the notification centre keeps it (notification-center.ts)
 *   seen(sessionId)         someone saw the session: what the centre has of it is read
 *   unreadSessions()        the sessions the centre has something unread of
 */
export function createSessionAlerts({
  emit, titleOf, isLooking, onPhone, show, close, wanted = () => true, record = () => {}, seen = () => {}, unreadSessions = () => [],
  now = Date.now, setTimer = setTimeout, clearTimer = clearTimeout,
}: SessionAlertsDeps) {
  // session id → { busy, over, said, pending: { alert, timer } | null, alert | null }
  // `said`: this turn's end or question is spoken for, until the CLI works again.
  const sessions = new Map<string, AlertState>();

  function stateOf(id: string): AlertState {
    let state = sessions.get(id);
    if (!state) sessions.set(id, state = { busy: false, over: false, said: false, pending: null, alert: null });
    return state;
  }

  function dropPending(state: AlertState): void {
    if (!state.pending) return;
    clearTimer(state.pending.timer);
    state.pending = null;
  }

  /** Someone opened the session, or marked it read. */
  function opened(id: string): void {
    read(id);
    seen(id);
  }

  /** The session was looked at, answered or is gone: nothing more to say about it. */
  function read(id: string): void {
    const state = sessions.get(id);
    if (!state) return;
    dropPending(state);
    if (!state.alert) return;
    state.alert = null;
    close(id);
    emit('session-alert-cleared', id);
  }

  function publish(state: AlertState, alert: SaidAlert): void {
    state.alert = alert;
    emit('session-alert', alert);
    show(alert);
  }

  function announce(state: AlertState, alert: SessionAlert): void {
    const id = alert.sessionId;
    if (!wanted(alert.kind) || onPhone(id) || isLooking(id)) return;
    const said = { ...alert, title: titleOf(id) || 'A session', at: now() };
    publish(state, said);
    record(said);
  }

  function schedule(state: AlertState, alert: SessionAlert, delay: number): void {
    dropPending(state);
    // `alert` is the one `rekey` renames while it waits.
    const timer = setTimer(() => {
      state.pending = null;
      announce(state, alert);
    }, delay);
    timer.unref?.();
    state.pending = { alert, timer };
  }

  function attention(id: string, body: string, diffId?: string): void {
    const state = stateOf(id);
    // One question, one alert; and a change to review says more than the words around it.
    if (!diffId && (state.alert?.kind === 'attention' || latest(state)?.diffId)) return;
    state.said = true;
    schedule(state, { sessionId: id, kind: 'attention', body, ...(diffId ? { diffId } : {}) }, ATTENTION_DELAY_MS);
  }

  function finished(id: string): void {
    const state = stateOf(id);
    state.busy = false;
    if (state.said || latest(state)?.kind === 'attention') return;
    state.said = true;
    schedule(state, { sessionId: id, kind: 'finished', body: FINISHED_BODY }, FINISHED_DELAY_MS);
  }

  function busyChanged(id: string, busy: boolean): void {
    if (!busy) {
      // Only a session that was working can finish.
      if (sessions.get(id)?.busy) finished(id);
      return;
    }
    const state = stateOf(id);
    state.busy = true;
    state.over = false;
    state.said = false;
    // A question was answered, or a new turn began.
    read(id);
  }

  function diffGone(id: string, diffId?: string): void {
    const state = sessions.get(id);
    const current = state && latest(state);
    if (current?.diffId && (!diffId || current.diffId === diffId)) read(id);
  }

  function exited(id: string): void {
    const state = sessions.get(id);
    if (!state) return;
    // A question nobody can answer any more goes; "finished" stays true.
    if (latest(state)?.kind === 'attention') read(id);
    state.busy = false;
    state.over = true;
    state.said = false;
  }

  function rekey(oldId: string, newId: unknown): void {
    const state = sessions.get(oldId);
    if (!state || typeof newId !== 'string' || !newId || oldId === newId) return;
    sessions.delete(oldId);
    sessions.set(newId, state);
    if (state.pending) state.pending.alert.sessionId = newId;
    if (!state.alert) return;
    close(oldId);
    emit('session-alert-cleared', oldId);
    publish(state, { ...state.alert, sessionId: newId });
  }

  /** A broadcast.js destination. */
  const answered = (id: string): void => { if (isQuestion(sessions.get(id))) read(id); };
  const eventSink = createRouter({ busyChanged, attention, finished, answered, diffGone, exited, rekey });

  /**
   * A mark of the window's went. The user read it, unless the session works
   * again or has ended, which take its marks away by themselves.
   */
  const noticesChanged = createMarksFollower((id) => {
    const state = sessions.get(id);
    if (state?.busy || state?.over) read(id);
    else opened(id);
  });

  /** What is in front changed: the alerts of what is looked at now are read. */
  function refresh(): void {
    for (const [id, state] of sessions) if (state.alert && isLooking(id)) read(id);
    for (const id of unreadSessions()) if (isLooking(id)) seen(id);
  }

  /** The alerts that stand, for a phone that connects. */
  function snapshot(): SaidAlert[] {
    return [...sessions.values()].map(state => state.alert).filter((alert): alert is SaidAlert => Boolean(alert));
  }

  return { eventSink, read, opened, noticesChanged, refresh, snapshot };
}
