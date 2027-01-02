// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The size of the context of each open session, for the windows and the
// phones. Nothing polls: a session is read when its transcript changed, when
// its turn ends and when it is first heard of, and at most once in a while.
// The read itself is the transcript worker's. With the switch off (Settings ›
// Features) nothing is read and no value is left.

import type { ContextUsage } from '../../shared/src/remote/dto';
import { fieldsOf, isList, messageOf } from '../common/unknown-values';

/** The least time between two reads of one session. */
const GAP_MS = 5000;

interface LiveSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  realSessionId?: string | null;
  /** What get-session-states says of it (session-states.ts); none while unknown. */
  _context?: ContextUsage;
}

/** A cached session, as far as it tells that its transcript changed; the read takes the row whole. */
interface CachedRow {
  runtime?: string;
  sessionId?: string;
  folder?: string;
  sessionFile?: string | null;
  fileMtime?: string | number | null;
  indexedBytes?: number | null;
}

interface ContextUsageDeps {
  activeSessions: Map<string, LiveSession>;
  getCachedSession: (sessionId: string) => CachedRow | null | undefined;
  getSetting: (key: string) => unknown;
  transcripts: { contextUsage(row: CachedRow): Promise<ContextUsage | null> };
  emit(channel: string, ...args: unknown[]): void;
  log: { debug?(...args: unknown[]): void };
}

interface Watched {
  /** The transcript as it was when it was last read. */
  stamp?: string;
  readAt: number;
  timer?: ReturnType<typeof setTimeout>;
}

const stampOf = (row: CachedRow): string => JSON.stringify([row.sessionFile, row.fileMtime, row.indexedBytes]);

const isSame = (a: ContextUsage | undefined, b: ContextUsage | null): boolean => a?.tokens === b?.tokens && a?.window === b?.window;

class ContextWatch {
  readonly #get: () => ContextUsageDeps;
  readonly #watched = new WeakMap<LiveSession, Watched>();

  constructor(get: () => ContextUsageDeps) {
    this.#get = get;
  }

  /** What the app broadcasts (broadcast.ts) that can mean a new value. */
  hear(channel: string, args: unknown[]): void {
    if (channel === 'terminal-data') this.#firstHeard(String(args[0]));
    else if (channel === 'projects-changed') this.#readChanged();
    else if (channel === 'cli-busy-state' && args[1] === false) this.#ask(String(args[0]));
    else if (channel === 'session-detected' || channel === 'session-forked') this.#ask(String(args[1]));
    else if (channel === 'global-settings-changed') this.#switched(fieldsOf(args[0]).changed);
  }

  /** On where nothing is set, as at a first start, before any setting is kept. */
  #isOn(): boolean {
    return fieldsOf(this.#get().getSetting('global')).showContextUsage !== false;
  }

  /** The sessions of a CLI that run now, each once under its id. */
  #open(): [string, LiveSession][] {
    const byId = new Map<LiveSession, string>();
    for (const [key, session] of this.#get().activeSessions) {
      if (!session.exited && !session.isPlainTerminal) byId.set(session, session.realSessionId || key);
    }
    return [...byId].map(([session, id]) => [id, session]);
  }

  #watchedOf(session: LiveSession): Watched {
    const known = this.#watched.get(session);
    if (known) return known;
    const made: Watched = { readAt: -GAP_MS };
    this.#watched.set(session, made);
    return made;
  }

  /** A session just opened or resumed may never change: its first output reads it. Every chunk comes here: cheap once known. */
  #firstHeard(sessionId: string): void {
    const session = this.#get().activeSessions.get(sessionId);
    if (!session || session.isPlainTerminal || this.#watched.has(session)) return;
    this.#watchedOf(session);
    this.#ask(sessionId);
  }

  #readChanged(): void {
    if (!this.#isOn()) return;
    for (const [id, session] of this.#open()) {
      const row = this.#get().getCachedSession(id);
      if (row && stampOf(row) !== this.#watchedOf(session).stamp) this.#schedule(id, session);
    }
  }

  #ask(sessionId: string): void {
    const session = this.#get().activeSessions.get(sessionId);
    if (session && !session.isPlainTerminal && this.#isOn()) this.#schedule(sessionId, session);
  }

  /** Reads now, or once the gap since the last read has passed; one that waits covers what is asked meanwhile. */
  #schedule(sessionId: string, session: LiveSession): void {
    const watched = this.#watchedOf(session);
    if (watched.timer) return;
    const wait = watched.readAt + GAP_MS - Date.now();
    if (wait <= 0) {
      void this.#read(sessionId, session);
      return;
    }
    watched.timer = setTimeout(() => {
      delete watched.timer;
      // Under the id it has then: a fork may have given it another.
      void this.#read(session.realSessionId || sessionId, session);
    }, wait);
    watched.timer.unref();
  }

  async #read(sessionId: string, session: LiveSession): Promise<void> {
    const { getCachedSession, transcripts, log } = this.#get();
    const row = session.exited || !this.#isOn() ? null : getCachedSession(sessionId);
    if (!row) return; // not indexed yet: the change that indexes it comes
    const watched = this.#watchedOf(session);
    watched.readAt = Date.now();
    watched.stamp = stampOf(row);
    try {
      const usage = await transcripts.contextUsage(row);
      // Switched off, or ended, while it was read.
      if (session.exited || !this.#isOn()) return;
      // A fork or a detection meanwhile: told under the old id, it would bring that session back as running.
      const now = session.realSessionId || sessionId;
      if (now === sessionId) this.#publish(sessionId, session, usage);
      else this.#schedule(now, session);
    } catch (err) {
      log.debug?.(`[context] session=${sessionId} not read: ${messageOf(err)}`);
    }
  }

  #publish(sessionId: string, session: LiveSession, usage: ContextUsage | null): void {
    if (isSame(session._context, usage)) return;
    if (usage) session._context = usage;
    else delete session._context;
    this.#get().emit('session-context', sessionId, usage);
  }

  #switched(changed: unknown): void {
    if (!isList(changed) || !changed.includes('showContextUsage')) return;
    const on = this.#isOn();
    for (const [id, session] of this.#open()) {
      if (on) this.#schedule(id, session);
      else this.#forget(id, session);
    }
  }

  #forget(sessionId: string, session: LiveSession): void {
    const watched = this.#watchedOf(session);
    clearTimeout(watched.timer);
    delete watched.timer;
    delete watched.stamp;
    this.#publish(sessionId, session, null);
  }
}

/** Follows what is broadcast; main.ts's state is read through `get` when something is heard. */
function watchContextUsage(addSink: (sink: (channel: string, args: unknown[]) => void) => unknown, get: () => ContextUsageDeps): void {
  const watch = new ContextWatch(get);
  addSink((channel, args) => watch.hear(channel, args));
}

export { GAP_MS, watchContextUsage };
export type { ContextUsageDeps, LiveSession };
