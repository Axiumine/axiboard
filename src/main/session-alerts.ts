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
//
// An alert carries the agent's words (its question, the end of its last
// message), unless the user keeps them off the computer or the phone.

import { present } from '../common/present';
import { fieldsOf } from '../common/unknown-values';
import { ATTENTION_BODY, cleanAlertText, FINISHED_BODY, wordedAs } from './alert-words';

// A turn's end waits a moment: a blocked CLI goes idle just before it says what
// it asks, and a CLI between two steps goes idle and busy again.
export const FINISHED_DELAY_MS = 1500;
// A question can be said twice at once (the title, then a notification): the
// words of the last one count.
export const ATTENTION_DELAY_MS = 500;
// A question raised without its words waits for them, to be said once: Claude
// Code's notice, which has them, comes about six seconds later.
export const WORDS_DELAY_MS = 8000;

const baseName = (filePath: unknown): string | undefined => String(filePath || '').split(/[\\/]/).pop();

export interface SessionAlert {
  sessionId: string;
  kind: 'attention' | 'finished';
  body: string;
  diffId?: string;
  title?: string;
  at?: number;
  /** A session that works and went quiet (session-quiet.ts) or is back from Later, not one that asks: how it is said without any words of its own. */
  quiet?: string;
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
  /** Whether the agent's words go there (Settings); elsewhere the fixed sentence. */
  quotes?: (where: 'computer' | 'phone') => boolean;
  /** What the agent said at the end of the turn that began at `since`; '' when it cannot be read. */
  lastSaid?: (sessionId: string, since: number) => Promise<string>;
  /** The words of an alert already said came late: the centre takes them, without a second alert. */
  reword?: (alert: SaidAlert) => void;
  /** The CLI's own title for the session, which its notices start with. */
  cliTitleOf?: (sessionId: string) => string | null | undefined;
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
  /** When the CLI last began to work: what it says from then on is this turn's. */
  since?: number;
  pending: { alert: SessionAlert; timer: Timer } | null;
  alert: SaidAlert | null;
}

/** Whether an alert says that the session waits for the user, and not only that it is quiet. */
const asks = (alert: SessionAlert | null | undefined): boolean => alert?.kind === 'attention' && alert.quiet === undefined;

const latest = (state: AlertState): SessionAlert | null | undefined => state.pending?.alert || state.alert;

/** Whether what is said of a session is a question of its CLI, and not a change to review. */
function isQuestion(state: AlertState | undefined): boolean {
  const alert = state && latest(state);
  return asks(alert) && !alert?.diffId;
}

/** A question got its answer: what was said of it is taken back, and a turn that goes on has its end still to tell. */
function takeAnswer(state: AlertState | undefined, read: () => void): void {
  if (isQuestion(state)) read();
  if (state?.busy && !latest(state)) state.said = false;
}

/** A question said, or waiting to be, with the generic sentence only. */
const lacksWords = (alert: SessionAlert | null | undefined): boolean => alert?.kind === 'attention' && !alert.diffId && alert.body === ATTENTION_BODY;

/** Whether a new question, or a change to review, adds nothing to what is being said. */
function addsNothing(state: AlertState, asked: string, diffId?: string): boolean {
  // One question, one alert; and a change to review says more than the words around it.
  if (!diffId && (asks(state.alert) || latest(state)?.diffId)) return true;
  // What was asked in words is not replaced by the generic sentence.
  return asked === ATTENTION_BODY && asks(latest(state));
}

/** What the router below tells: each with the session's id first. */
interface AlertEvents {
  busyChanged: (id: string, busy: boolean) => void;
  attention: (id: string, body: string, diffId?: string) => void;
  finished: (id: string) => void;
  words: (id: string, text: string) => void;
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
    // The notice of a question that is raised already: only its words are news.
    else on.words(id, textOf(args[1]) ?? '');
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
    // Of an app outside Axiboard (app/confirmation-wiring.ts).
    ['client-question', (id, args) => { on.attention(id, String(args[1])); }],
    ['client-question-over', (id) => { on.answered(id); }],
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

/** How an alert is said and taken back, on the computer and on the phones. */
function createVoice({
  emit, titleOf, isLooking, onPhone, show, close, wanted = () => true, record = () => {}, quotes = () => true, now = Date.now,
}: SessionAlertsDeps) {
  const forPhone = (alert: SaidAlert): SaidAlert => wordedAs(alert, quotes('phone'));
  // Whether a quiet session is told of is a setting of its own, read before this.
  const audible = (alert: SessionAlert): boolean => (alert.quiet !== undefined || wanted(alert.kind)) && !onPhone(alert.sessionId) && !isLooking(alert.sessionId);

  function publish(state: AlertState, alert: SaidAlert): void {
    state.alert = alert;
    emit('session-alert', forPhone(alert));
    show(wordedAs(alert, quotes('computer')));
  }

  function announce(state: AlertState, alert: SessionAlert): void {
    if (!audible(alert)) return;
    const said = { ...alert, title: titleOf(alert.sessionId) || 'A session', at: now() };
    publish(state, said);
    // As it is: the centre words it for each who lists it.
    record(said);
  }

  function takeBack(id: string): void {
    close(id);
    emit('session-alert-cleared', id);
  }

  return { publish, announce, takeBack, forPhone, audible };
}

type Voice = ReturnType<typeof createVoice>;

/** The agent's own words in an alert: at the end of a turn, and for a question raised without them. */
function createQuoting({ quotes = () => true, lastSaid, reword = () => {}, cliTitleOf = () => null }: SessionAlertsDeps, voice: Voice, wait: (state: AlertState, alert: SessionAlert, delay: number) => void) {
  const quoted = (): boolean => quotes('computer') || quotes('phone');
  const clean = (sessionId: string, text: string): string => cleanAlertText(text, cliTitleOf(sessionId));

  /** The end of a turn waits, still pending, for what the agent said; the transcript is read only for an alert that is to be said. */
  function say(state: AlertState, alert: SessionAlert): void {
    const { since } = state;
    const reads = alert.kind === 'finished' && voice.audible(alert) && quoted();
    if (!reads || !lastSaid || since === undefined) {
      state.pending = null;
      voice.announce(state, alert);
      return;
    }
    void lastSaid(alert.sessionId, since).catch(() => '').then((text) => {
      // Meanwhile it was read, the CLI went on, or a question took its place.
      if (state.pending?.alert !== alert) return;
      state.pending = null;
      const body = cleanAlertText(text);
      voice.announce(state, body ? { ...alert, body } : alert);
    });
  }

  /** A question is said after a moment, later when its words are still to come. */
  const ask = (state: AlertState, alert: SessionAlert): void => { wait(state, alert, lacksWords(alert) && quoted() ? WORDS_DELAY_MS : ATTENTION_DELAY_MS); };

  /**
   * The words of a question that was raised without them: the same alert, not a
   * second one. One already said is not sent again (an installed phone would
   * ring again, and bring back what was swiped away): the centre takes the words.
   */
  function words(state: AlertState, text: string): void {
    const waiting = latest(state);
    if (!lacksWords(waiting)) return;
    const body = clean(present(waiting, 'the question').sessionId, text);
    if (!body || body === ATTENTION_BODY) return;
    if (state.pending) {
      // Its words came: it is said as soon as any other.
      wait(state, { ...state.pending.alert, body }, ATTENTION_DELAY_MS);
      return;
    }
    // What lacks words and does not wait has been said.
    state.alert = { ...present(state.alert, 'the alert that stands'), body };
    reword(state.alert);
  }

  return { say, words, clean, ask };
}

/** What is said of a session that is not its CLI's: it works but has been quiet for long (session-quiet.ts), or is back from Later. */
function createOwnAlerts(sessions: ReadonlyMap<string, AlertState>, stateOf: (id: string) => AlertState, voice: ReturnType<typeof createVoice>) {
  return {
    /** Said once, unless something else is. */
    quiet: (sessionId: string, { body, plain }: { body: string; plain: string }): void => {
      const state = stateOf(sessionId);
      if (!latest(state)) voice.announce(state, { sessionId, kind: 'attention', body, quiet: plain });
    },
    /** It was set aside until now (session-later.ts): said over a turn that ended meanwhile, not over a question. */
    returned: (sessionId: string, { body, plain }: { body: string; plain: string }): void => {
      const state = stateOf(sessionId);
      if (!asks(latest(state))) voice.announce(state, { sessionId, kind: 'attention', body, quiet: plain });
    },
    /** It moves again: that it was quiet is old. What waits to be said stays, such as the end of the turn. */
    stirred: (id: string): void => {
      const state = sessions.get(id);
      if (state?.alert?.quiet === undefined) return;
      state.alert = null;
      voice.takeBack(id);
    },
  };
}

/** Where each session stands, what waits to be said of it, and taking all back once it is seen. */
function createStates(deps: SessionAlertsDeps, voice: Voice) {
  const { seen = () => {}, setTimer = setTimeout, clearTimer = clearTimeout } = deps;
  // session id → { busy, over, said, since, pending: { alert, timer } | null, alert | null }
  // `said`: this turn's end or question is spoken for, until the CLI works again.
  const sessions = new Map<string, AlertState>();
  const quoting = createQuoting(deps, voice, schedule);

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
    voice.takeBack(id);
  }

  function schedule(state: AlertState, alert: SessionAlert, delay: number): void {
    dropPending(state);
    // `alert` is the one `rekey` renames while it waits.
    const timer = setTimer(() => { quoting.say(state, alert); }, delay);
    timer.unref?.();
    state.pending = { alert, timer };
  }

  return { sessions, stateOf, opened, read, schedule, quoting };
}

type States = ReturnType<typeof createStates>;

/** What the turns of a session raise: a question, its end, the start of another. */
function createTurns({ sessions, stateOf, read, schedule, quoting }: States, now: () => number) {
  function words(id: string, text: string): void {
    const state = sessions.get(id);
    if (state) quoting.words(state, text);
  }

  function attention(id: string, body: string, diffId?: string): void {
    const state = stateOf(id);
    const asked = diffId ? body : quoting.clean(id, body) || ATTENTION_BODY;
    if (addsNothing(state, asked, diffId)) {
      if (!diffId) quoting.words(state, body);
      return;
    }
    state.said = true;
    quoting.ask(state, { sessionId: id, kind: 'attention', body: asked, ...(diffId ? { diffId } : {}) });
  }

  function finished(id: string): void {
    const state = stateOf(id);
    state.busy = false;
    if (state.said || asks(latest(state))) return;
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
    if (!state.busy) state.since = now();
    state.busy = true;
    state.over = false;
    state.said = false;
    // A question was answered, or a new turn began.
    read(id);
  }

  return { words, attention, finished, busyChanged };
}

/** What ends an alert, or moves it: a change that is gone, a CLI that ended, a session with a new id. */
function createEndings({ sessions, read }: States, voice: Voice) {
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
    voice.takeBack(oldId);
    voice.publish(state, { ...state.alert, sessionId: newId });
  }

  return { diffGone, exited, rekey };
}

/**
 * deps, all required but the notification centre's, the words', the clock and the timers:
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
 *   quotes(where)           the agent's words go there (Settings)
 *   lastSaid(id, since)     what the agent said last in the turn (turn-text.ts)
 *   reword(alert)           the centre takes an alert's late words
 *   cliTitleOf(sessionId)   the CLI's own title for it (claude-signals.ts)
 */
export function createSessionAlerts(deps: SessionAlertsDeps) {
  const { isLooking, seen = () => {}, unreadSessions = () => [], now = Date.now } = deps;
  const voice = createVoice(deps);
  const states = createStates(deps, voice);
  const { sessions, stateOf, opened, read } = states;

  /** A broadcast.js destination. */
  const answered = (id: string): void => { takeAnswer(sessions.get(id), () => { read(id); }); };
  const eventSink = createRouter({ ...createTurns(states, now), ...createEndings(states, voice), answered });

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
    return [...sessions.values()].map(state => state.alert).filter((alert): alert is SaidAlert => Boolean(alert)).map(voice.forPhone);
  }

  return { eventSink, read, opened, noticesChanged, refresh, snapshot, ...createOwnAlerts(sessions, stateOf, voice) };
}
