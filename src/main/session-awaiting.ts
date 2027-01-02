// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session whose turn is over and that waits for other sessions, a time, checks or a file: it goes on by itself, so it
// is not finished, for the sessions that wait for it and for the user. Only what is sure counts, and all of it ends by
// itself: a wait_for_sessions still open (a CLI moves a long call to the background and ends the turn) and the rows of
// wait_until. This module alone says so, in `_awaiting` and with the session-awaiting event; everything else reads it.
//
// It is said while the session works too, where "working" hides it: the end of a turn finds it known already.
//
// The end settles. When the last wait closes, what it brings starts a turn a moment later: only if none starts is the
// session finished. The longest way is the wake of a wait_until, typed twice when the first line was lost
// (squad-delivery.ts).

import type { AwaitedThing, SessionAwaiting, SessionBackground } from '../../shared/src/remote/dto';
import { isList, isRecord } from '../common/unknown-values';
import { checkName } from './agents/wait-conditions';
import { TICK_MS, type Wait } from './agents/wait-until';
import { circleOf } from './session-awaiting-circle';
import type { FollowedSession } from './session-control-live-types';
import { asksUser, type QuietSession } from './session-quiet';
import { CHECK_AFTER_MS, ENTER_AFTER_MS, IDLE_DELAY_MS } from './squad-delivery';

/** The second line of a wake, and its Enter, plus what a CLI on a busy computer may take to show that it works. */
export const SETTLE_MS = IDLE_DELAY_MS + ENTER_AFTER_MS + CHECK_AFTER_MS + ENTER_AFTER_MS + 5000;
/** A wait whose time is over, and that the look of the waits has not closed yet. */
export const LATE_SETTLE_MS = TICK_MS + SETTLE_MS;
/** A CLI that waits again for what is still pending goes on with one wait, for who looks at it. */
const SAME_WAIT_MS = 2 * 60_000;
/** The sessions that were waiting, for the next start of the app. */
const SAVED = 'sessionsAwaiting';
const HEARD = new Set(['cli-busy-state', 'cli-subagent-state', 'terminal-notification', 'process-exited', 'session-detected', 'session-forked', 'unattended-changed']);

export interface AwaitingSession extends QuietSession {
  _awaiting?: SessionAwaiting;
  /** It waits for a session that waits for it in turn: for the tools and the waits it is idle, or neither would go on. */
  _inCircle?: boolean;
  _background?: SessionBackground;
}

type Timer = ReturnType<typeof setTimeout>;
type Emit = (channel: string, ...args: unknown[]) => void;

export interface AwaitingDeps {
  sessions: () => Iterable<[string, AwaitingSession], unknown, unknown>;
  /** The id a session has now, and one followed while a call runs (session-control-live.ts). */
  live: () => { currentId: (id: string) => string; follow: (id: string) => FollowedSession };
  titleOf: (sessionId: string) => string;
  emit: Emit;
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => unknown;
}

/** One wait of a session: an open call, or a row of wait_until. */
export interface OneWait {
  sessionId: string;
  since: number;
  until: number;
  for: AwaitedThing[];
  /** The row's id; none for a call. */
  row?: string;
}

interface OpenCall {
  caller: FollowedSession;
  targets: FollowedSession[];
  since: number;
  until: number;
}

/** What is kept of a session between two looks. */
interface Kept {
  settling?: { timer: Timer; isLate: boolean };
  rows: string[];
  worked: boolean;
  /** A wait_until closed while it worked: its message comes after the turn, and starts another. */
  isOwed: boolean;
  /** The user wrote to it, and the turn that answers has not begun, or has stopped to ask. */
  isAsked: boolean;
  /** The turn at work, or the last one, began after the user wrote. */
  isAnswering: boolean;
  /** Its last call that ended, to go on counting from it. */
  ended?: { sessions: string[]; since: number; at: number };
}

const isWorking = (session: AwaitingSession): boolean => !!(session._cliBusy || session._subagentsBusy);
const baseName = (file: string): string => file.slice(Math.max(file.lastIndexOf('/'), file.lastIndexOf('\\')) + 1);
const isSame = (a: unknown, b: unknown): boolean => JSON.stringify(a) === JSON.stringify(b);
const isSaved = (value: unknown): value is SessionAwaiting => isRecord(value) && typeof value.since === 'number' && typeof value.until === 'number' && isList(value.for);

/** The state of a session that awaits, and what its CLI runs in the background, told to the windows and the phones. */
export function sayAwaiting(emit: Emit, id: string, { _awaiting = null, _background = null }: { _awaiting?: SessionAwaiting | null; _background?: SessionBackground | null }): void {
  emit('session-awaiting', id, _awaiting, _background);
}

/** What a row waits for; null for the "continue" of the user's, which waits for no one's work. */
function awaitedBy(spec: Wait['spec'], currentId: (id: string) => string): AwaitedThing | null {
  if (spec.kind === 'continue') return null;
  if (spec.kind === 'session') return { kind: 'session', sessionId: currentId(spec.sessionId) };
  if (spec.kind === 'ci') return { kind: 'ci', checks: checkName(spec) };
  return spec.kind === 'file' ? { kind: 'file', name: baseName(spec.path) } : { kind: 'time', at: spec.at };
}

export class SessionAwaitings {
  readonly #deps: AwaitingDeps;
  readonly #calls = new Set<OpenCall>();
  readonly #kept = new WeakMap<AwaitingSession, Kept>();
  #rows: () => Wait[] = () => [];
  #next: Timer | undefined;
  /** The settings keep who was waiting once what they said before has been read. */
  #isRestored = false;

  constructor(deps: AwaitingDeps) {
    this.#deps = deps;
  }

  /** The rows of wait_until, once the app has made them (app/unattended-wiring.ts). */
  serveRows(rows: () => Wait[]): void {
    this.#rows = rows;
  }

  /** Every event of the app comes through here; most are not about this. */
  onEvent(channel: string): void {
    if (HEARD.has(channel)) this.look();
  }

  /** A wait_for_sessions that begins; what it returns ends it. */
  begin(callerId: string, sessionIds: readonly string[], seconds: number): () => void {
    const { follow } = this.#deps.live();
    const now = Date.now();
    const call: OpenCall = { caller: follow(callerId), targets: sessionIds.map(follow), since: now, until: now + seconds * 1000 };
    const last = this.#keptOfId(call.caller.id)?.ended;
    if (last && now - last.at < SAME_WAIT_MS && call.targets.every(({ id }) => last.sessions.includes(id))) call.since = last.since;
    this.#calls.add(call);
    this.look();
    return () => {
      const kept = this.#keptOfId(call.caller.id);
      if (kept) kept.ended = { sessions: call.targets.map(({ id }) => id), since: call.since, at: Date.now() };
      this.#calls.delete(call);
      for (const followed of [call.caller, ...call.targets]) followed.release();
      this.look();
    };
  }

  /** The user wrote to a session: one that awaits answers, and the end of that turn is told though it goes on awaiting. */
  wrote(sessionId: string): void {
    const session = this.#open().get(sessionId);
    if (!session?._awaiting || asksUser(session)) return;
    this.#keptOf(session).isAsked = true;
    this.look();
  }

  /**
   * After a restart, once the sessions are picked up: the calls are gone, the rows still hold, and who was waiting with
   * neither has a moment to go on, then is finished.
   */
  restore(): void {
    const saved = this.#deps.getSetting(SAVED);
    const open = this.#open();
    this.#isRestored = true;
    for (const [savedId, awaiting] of Object.entries(isRecord(saved) ? saved : {})) {
      const id = this.#deps.live().currentId(savedId);
      const session = open.get(id);
      if (!session || session._awaiting || !isSaved(awaiting)) continue;
      session._awaiting = awaiting;
      sayAwaiting(this.#deps.emit, id, session);
    }
    this.look();
    this.#save();
  }

  /** Looks at every session once, and says what changed. */
  look(): void {
    const now = Date.now();
    const open = this.#open();
    const waits = this.#waits();
    // A call that is open closes by itself: after a sleep its timer may come long after its time.
    const counted = waits.filter((wait) => wait.row === undefined || now < wait.until);
    const circle = circleOf(open, counted);
    const changed = [...open].filter(([id, session]) => {
      const before = [session._awaiting, session._inCircle];
      this.#update(session, { waits: waits.filter((wait) => wait.sessionId === id), counted: counted.filter((wait) => wait.sessionId === id) });
      if (session._awaiting && circle.has(id)) session._inCircle = true;
      else delete session._inCircle;
      return !isSame(before, [session._awaiting, session._inCircle]);
    });
    this.#lookAgainAt(Math.min(...counted.filter((wait) => wait.row !== undefined).map((wait) => wait.until)));
    if (!changed.length) return;
    this.#save();
    for (const [id, session] of changed) sayAwaiting(this.#deps.emit, id, session);
  }

  /** The sessions of a CLI that have a terminal, each once under its id. */
  #open(): Map<string, AwaitingSession> {
    return new Map([...this.#deps.sessions()].filter(([, session]) => !session.isPlainTerminal).map(([key, session]) => [session.realSessionId || key, session]));
  }

  #keptOfId(id: string): Kept | undefined {
    const session = this.#open().get(id);
    return session && this.#keptOf(session);
  }

  #keptOf(session: AwaitingSession): Kept {
    const kept = this.#kept.get(session) ?? { rows: [], worked: false, isOwed: false, isAsked: false, isAnswering: false };
    this.#kept.set(session, kept);
    return kept;
  }

  #waits(): OneWait[] {
    const currentId = (id: string): string => this.#deps.live().currentId(id);
    const calls = [...this.#calls].map(({ caller, targets, since, until }): OneWait => ({ sessionId: caller.id, since, until, for: targets.map(({ id }) => ({ kind: 'session', sessionId: id })) }));
    const rows = this.#rows().flatMap(({ id, sessionId, spec, createdAt, expiresAt }): OneWait[] => {
      const thing = awaitedBy(spec, currentId);
      return thing ? [{ sessionId: currentId(sessionId), since: createdAt, until: expiresAt, for: [thing], row: id }] : [];
    });
    return [...calls, ...rows];
  }

  /** `waits`: all of a session's. `counted`: those whose time is not over. */
  #update(session: AwaitingSession, { waits, counted }: { waits: OneWait[]; counted: OneWait[] }): void {
    const kept = this.#keptOf(session);
    this.#noteRows(session, kept, waits);
    if (session.exited) {
      delete session._background;
      this.#clear(session, kept);
    } else if (counted.length) {
      this.#stopSettling(kept);
      session._awaiting = { ...this.#said(counted), ...((kept.isAsked || kept.isAnswering) && { answering: true }) };
    } else if (session._awaiting && isWorking(session)) {
      // A call that closes gives its result to the turn that goes on; the message of a wait_until comes after it.
      if (waits.length || kept.isOwed) this.#stopSettling(kept);
      else this.#clear(session, kept);
    } else if (session._awaiting) {
      this.#settle(session, kept, waits.length > 0);
    }
  }

  #noteRows(session: AwaitingSession, kept: Kept, waits: readonly OneWait[]): void {
    const rows = waits.flatMap(({ row }) => (row === undefined ? [] : [row]));
    const works = isWorking(session);
    if (works && !kept.worked) Object.assign(kept, { isOwed: false, isAnswering: kept.isAsked, isAsked: false });
    // It stopped to ask in the middle of its answer: the turn that goes on is still that answer.
    else if (!works && kept.isAnswering && asksUser(session)) kept.isAsked = true;
    if (works && kept.rows.some((row) => !rows.includes(row))) kept.isOwed = true;
    Object.assign(kept, { rows, worked: works });
  }

  #said(waits: readonly OneWait[]): SessionAwaiting {
    const open = this.#open();
    const things = new Map<string, AwaitedThing>();
    for (const thing of waits.flatMap((wait) => wait.for)) things.set(JSON.stringify(thing), thing.kind === 'session' ? this.#named(thing.sessionId, open.get(thing.sessionId)) : thing);
    return { since: Math.min(...waits.map((wait) => wait.since)), until: Math.max(...waits.map((wait) => wait.until)), for: [...things.values()] };
  }

  #named(sessionId: string, session: AwaitingSession | undefined): AwaitedThing {
    const title = this.#deps.titleOf(sessionId);
    return { kind: 'session', sessionId, ...(title && { title }), ...(session && !session.exited && asksUser(session) && { asks: true }) };
  }

  #clear(session: AwaitingSession, kept: Kept): void {
    this.#stopSettling(kept);
    delete session._awaiting;
  }

  #stopSettling(kept: Kept): void {
    clearTimeout(kept.settling?.timer);
    delete kept.settling;
  }

  /** Nothing holds it any more: it is finished unless a turn starts. */
  #settle(session: AwaitingSession, kept: Kept, isLate: boolean): void {
    if (kept.settling?.isLate === isLate) return;
    this.#stopSettling(kept);
    const timer = setTimeout(
      () => {
        this.#clear(session, kept);
        kept.isOwed = false;
        this.#save();
        for (const [id, one] of this.#open()) if (one === session) sayAwaiting(this.#deps.emit, id, session);
      },
      isLate ? LATE_SETTLE_MS : SETTLE_MS,
    );
    timer.unref();
    kept.settling = { timer, isLate };
  }

  /** When the time of the next row is over, should nothing close it. */
  #lookAgainAt(at: number): void {
    clearTimeout(this.#next);
    if (!Number.isFinite(at)) return;
    this.#next = setTimeout(() => this.look(), at - Date.now());
    this.#next.unref();
  }

  #save(): void {
    if (!this.#isRestored) return;
    const saved = Object.fromEntries([...this.#open()].flatMap(([id, { _awaiting }]) => (_awaiting ? [[id, _awaiting]] : [])));
    if (!isSame(saved, this.#deps.getSetting(SAVED) ?? {})) this.#deps.setSetting(SAVED, saved);
  }
}
