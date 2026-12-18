// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with: the options of the open-terminal start that spawned it (recordLaunchLink in
// open-terminal-launch.ts), kept by session id for as long as the session has no transcript. A session whose CLI ended
// before it wrote one is started again as a new session (open-terminal.ts, shouldStartFresh), with these options when
// the start gives none, and a window that never started it (a session window it was popped out to, a project window,
// the main window after a reload) asks for its launch here (get-session-launch, ipc/sessions.ts), so that it starts
// again with its first prompt, its fork source and its worktree, not only with what the storage of the launches keeps
// (views/split/session-split.ts leaves the options of one launch out). They are kept in the database as well
// (session-launch-store.ts), so that they survive a restart of the app, and they are let go as soon as they are not
// asked for any more: the session has a transcript, or the user dismissed its row (forget-session-launch). It keeps
// the newest SESSION_LAUNCHES_MAX; past that, the oldest go.

import { startedOptions } from '../../common/started-launch';
import type { LaunchStore } from './session-launch-store';

type Options = Record<string, unknown>;

/** What a window is given: the options of the start that spawned the session (null when it was given none). */
export interface SessionLaunch {
  options: Options | null;
}

/** How many launches stay: the newest, as the storage of the launches in the renderer does. */
export const SESSION_LAUNCHES_MAX = 200;

class SessionLaunches {
  readonly #kept = new Map<string, Options | null>();
  #store: LaunchStore | null = null;

  /** A launch is no longer asked for: it goes, here and in the database. */
  #drop(sessionId: string): void {
    if (this.#kept.delete(sessionId)) this.#store?.remove(sessionId);
  }

  /** The launches of the sessions that have a transcript by now (`cached` finds their rows) are no longer asked for; `except` is the one just kept. */
  #settle(cached: (sessionId: string) => unknown, except?: string): void {
    for (const id of [...this.#kept.keys()]) if (id !== except && cached(id)) this.#drop(id);
  }

  /** Past the cap, the oldest go. */
  #trim(): void {
    for (const oldest of [...this.#kept.keys()]) {
      if (this.#kept.size <= SESSION_LAUNCHES_MAX) break;
      this.#drop(oldest);
    }
  }

  /**
   * A session was spawned as a new one with `options`, as the window asked for it. The `launch` of a session that
   * another one started is not kept: it holds what only main may set (session-control.js), and is already recorded.
   * A start that gives no options leaves a launch kept before as it is: a window that brings the session back to
   * itself starts it with none, and that is not a new choice. `cached` says which sessions have a transcript.
   */
  remember(sessionId: string, options: Options | null | undefined, cached: (sessionId: string) => unknown = () => null): void {
    const rest = { ...options };
    delete rest.launch;
    const given = Object.keys(rest).length > 0;
    if (!given && this.#kept.has(sessionId)) return;
    // Set again, it is the newest.
    this.#kept.delete(sessionId);
    this.#kept.set(sessionId, given ? rest : null);
    this.#store?.save(sessionId, given ? rest : null);
    this.#settle(cached, sessionId);
    this.#trim();
  }

  /**
   * The launch of a session, or null: none was kept (it was never started by the app) or the session has a
   * transcript by now (`cached` finds its row in the cache of the transcripts), which is where a resume goes from, and
   * then the launch is let go. A session that changed its id (codex's real one, a fork) wrote its transcript to do so,
   * and the launch kept under its first id is not asked for again.
   */
  of(sessionId: unknown, cached: (sessionId: string) => unknown): SessionLaunch | null {
    if (typeof sessionId !== 'string' || !this.#kept.has(sessionId)) return null;
    if (cached(sessionId)) {
      this.#drop(sessionId);
      return null;
    }
    return { options: this.#kept.get(sessionId) ?? null };
  }

  /**
   * The options a session is started again with, that never wrote a transcript and that open-terminal starts as a new
   * session in place of a resume: those its window gave, or, when it gave none (a window brings the session back to
   * itself once its CLI is gone), the launch kept, as a window would start it again (startedOptions: its plan item and
   * its schedule were recorded by its first start).
   */
  startWith<T extends Options>(sessionId: string, options: T | null | undefined): T | null | undefined {
    if (Object.keys(options ?? {}).length) return options;
    return (startedOptions(this.#kept.get(sessionId)) as T | null) ?? options;
  }

  /** The user removed the row of the session: its launch is not asked for again. */
  forget(sessionId: unknown): void {
    if (typeof sessionId === 'string') this.#drop(sessionId);
  }

  /**
   * Keep the launches in `store` from now on, and bring back those it holds, as the app was closed with them (the ones
   * of sessions that have a transcript now go at once). Called once, as the app starts.
   */
  keepIn(store: LaunchStore, cached: (sessionId: string) => unknown): void {
    this.#store = store;
    for (const [id, options] of store.load()) this.#kept.set(id, options);
    this.#settle(cached);
    this.#trim();
  }
}

export type { SessionLaunches };

/** Launches of their own, for a test. */
export function createSessionLaunches(): SessionLaunches {
  return new SessionLaunches();
}

/** The launches of the app. */
export const sessionLaunches = createSessionLaunches();
