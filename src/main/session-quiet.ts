// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session that works and has gone quiet: nothing written for a while, or one
// command that does not end, its subagents' too. Looked at once a minute, only
// while something works. The windows show for how long; once it is long enough
// the user is told, once a turn. Nothing is ever stopped here: a long command
// can be the work itself. A session that waits for the user is not quiet.

import { quietAlert } from '../../shared/src/session-quiet-text';
import type { SessionQuiet } from '../../shared/src/remote/dto';
import { messageOf } from '../common/unknown-values';
import type { ListedSession } from './activity/sources';
import type { WorkSigns } from './work-signs';

const MINUTE = 60_000;
export const LOOK_EVERY_MS = MINUTE;
/** Shorter than this and it is not worth a word on the row. */
const SHOWN_AFTER_MS = 5 * MINUTE;
/** A CLI goes idle for a moment between two steps: the turn goes on. */
const BETWEEN_STEPS_MS = 5000;
/** A subagent quiet for this long stops counting as at work (subagent-activity.ts): only its command says that it hangs. */
const HANGS_AFTER_MS = 30 * MINUTE;
const HEARD = new Set(['cli-busy-state', 'cli-subagent-state', 'process-exited']);

export interface QuietSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  realSessionId?: string | null;
  _cliBusy?: boolean;
  _subagentsBusy?: boolean;
  _titleAttention?: boolean;
  _needsAttention?: boolean;
  _confirming?: boolean;
  /** Its terminal was running before the app started (app/hc-adopt.ts). */
  adopted?: boolean;
  /** What get-session-states says of it (session-states.ts); none while it is not quiet. */
  _quiet?: SessionQuiet;
  /** Since when it works, for the Overview; none while it does not, or when the app was not there when it began. */
  _workingSince?: number;
}

export interface SessionQuietDeps {
  sessions: () => Iterable<[string, QuietSession], unknown, unknown>;
  row: (sessionId: string) => ListedSession | null | undefined;
  signsOf: (row: ListedSession, since: number) => WorkSigns;
  /** `isOn`: the switch in Features. `alertAfter`: minutes, 0 for no alert. */
  settings: () => { isOn: boolean; alertAfter: number };
  emit: (channel: string, ...args: unknown[]) => void;
  /** Tells the user (session-alerts.ts), and takes it back. */
  alert: (sessionId: string, words: { body: string; plain: string }) => void;
  takeBack: (sessionId: string) => void;
  log: { warn(message: string): void };
  now?: () => number;
}

interface Turn {
  since: number;
  /** When it went idle, while it is not known whether the turn is over. */
  idleAt?: number;
  told: boolean;
  /** `since` is when it began, not only when the app came to know of it. */
  isWhole: boolean;
}

/** Whether the session waits for an answer of the user's. */
export const asksUser = (session: Pick<QuietSession, '_titleAttention' | '_needsAttention' | '_confirming'>): boolean => !!(session._titleAttention || session._needsAttention || session._confirming);

const isSame = (a: SessionQuiet | undefined, b: SessionQuiet | null): boolean => a?.since === b?.since && a?.command === b?.command && a?.workingSince === b?.workingSince;

class QuietWatch {
  readonly #deps: SessionQuietDeps;
  readonly #now: () => number;
  readonly #turns = new WeakMap<QuietSession, Turn>();
  /** Those seen while they did not work: a turn of theirs that begins is heard of. */
  readonly #rested = new WeakSet<QuietSession>();
  #lookedAt: number;
  /** When the computer last woke: what slept with it is not late. */
  #awakeSince = 0;

  constructor(deps: SessionQuietDeps) {
    this.#deps = deps;
    this.#now = deps.now ?? Date.now;
    this.#lookedAt = this.#now();
  }

  /** A session began to work, or stopped: its row says so at once, and the time of a turn is known to the second. */
  hear(channel: string, [id]: unknown[]): void {
    if (HEARD.has(channel)) this.#lookAtAll(([sessionId]) => sessionId === id);
  }

  look(): void {
    const now = this.#now();
    if (now - this.#lookedAt > 3 * LOOK_EVERY_MS) this.#awakeSince = now;
    this.#lookedAt = now;
    this.#lookAtAll(() => true);
  }

  #lookAtAll(wanted: (one: [string, QuietSession]) => boolean): void {
    for (const [sessionId, session] of this.#open().filter(wanted)) {
      try {
        this.#lookAt(sessionId, session);
      } catch (err) {
        this.#deps.log.warn(`[quiet] session=${sessionId} not read: ${messageOf(err)}`);
      }
    }
  }

  /** The sessions of a CLI, each once under its id. */
  #open(): [string, QuietSession][] {
    const byId = new Map<QuietSession, string>();
    for (const [key, session] of this.#deps.sessions()) if (!session.isPlainTerminal) byId.set(session, session.realSessionId || key);
    return [...byId].map(([session, id]) => [id, session]);
  }

  /** The turn a session is in, begun now when it had none; one that is idle keeps it for a moment. */
  #turnOf(session: QuietSession): Turn | undefined {
    const turn = this.#turns.get(session);
    const now = this.#now();
    const isBetweenSteps = turn?.idleAt === undefined || now - turn.idleAt < BETWEEN_STEPS_MS;
    if (session._cliBusy || session._subagentsBusy) {
      if (turn && isBetweenSteps) {
        delete turn.idleAt;
        return turn;
      }
      const began: Turn = { since: now, told: false, isWhole: !session.adopted || this.#rested.has(session) };
      this.#turns.set(session, began);
      return began;
    }
    this.#rested.add(session);
    if (turn) turn.idleAt ??= now;
    return turn;
  }

  #lookAt(sessionId: string, session: QuietSession): void {
    const turn = session.exited ? undefined : this.#turnOf(session);
    this.#noteWork(session, turn);
    const quiet = turn && !asksUser(session) && this.#deps.settings().isOn ? this.#quietOf(sessionId, turn) : null;
    this.#publish(sessionId, session, quiet);
    if (turn && quiet) this.#tell(sessionId, turn, quiet);
    // Over, and nothing hangs: it is not looked into again.
    else if (turn?.idleAt !== undefined && this.#now() - turn.idleAt >= BETWEEN_STEPS_MS) this.#turns.delete(session);
  }

  #noteWork(session: QuietSession, turn: Turn | undefined): void {
    if (turn?.isWhole && turn.idleAt === undefined) session._workingSince = turn.since;
    else delete session._workingSince;
  }

  #tell(sessionId: string, turn: Turn, quiet: SessionQuiet): void {
    const { alertAfter } = this.#deps.settings();
    const now = this.#now();
    if (turn.told || !alertAfter || now - Math.max(quiet.since, this.#awakeSince) < alertAfter * MINUTE) return;
    turn.told = true;
    this.#deps.alert(sessionId, quietAlert(quiet, now));
  }

  /** For how long it is quiet before it is shown: 5 minutes, or less when the user wants to be told sooner. */
  #shownAfter(): number {
    const { alertAfter } = this.#deps.settings();
    return alertAfter ? Math.min(SHOWN_AFTER_MS, alertAfter * MINUTE) : SHOWN_AFTER_MS;
  }

  /** Since when a turn is quiet; null while it is not, or not for long. */
  #quietOf(sessionId: string, turn: Turn): SessionQuiet | null {
    const now = this.#now();
    const after = this.#shownAfter();
    const row = now - turn.since >= after ? this.#deps.row(sessionId) : null;
    if (!row) return null;
    const { lastAt, command } = this.#deps.signsOf(row, turn.since);
    const isLong = !!command && now - command.since >= after;
    // The main agent is idle and no subagent writes: only a subagent's command that never ended keeps the turn.
    const isIdle = turn.idleAt !== undefined;
    if (isIdle && !(command?.ofSubagent && now - command.since >= HANGS_AFTER_MS)) return null;
    if (isLong) return { workingSince: turn.since, since: command.since, command: command.command };
    return now - lastAt >= after ? { workingSince: turn.since, since: lastAt } : null;
  }

  #publish(sessionId: string, session: QuietSession, quiet: SessionQuiet | null): void {
    if (isSame(session._quiet, quiet)) return;
    if (quiet) session._quiet = quiet;
    else delete session._quiet;
    this.#deps.emit('session-quiet', sessionId, quiet);
    // It moves again, or its turn ended: what was said is old.
    if (!quiet) this.#deps.takeBack(sessionId);
  }
}

/** Follows what is broadcast, and looks at what works once a minute. */
export function watchSessionQuiet(addSink: (sink: (channel: string, args: unknown[]) => void) => unknown, deps: SessionQuietDeps): QuietWatch {
  const watch = new QuietWatch(deps);
  addSink((channel, args) => {
    watch.hear(channel, args);
  });
  setInterval(() => {
    watch.look();
  }, LOOK_EVERY_MS).unref();
  return watch;
}
