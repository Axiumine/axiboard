// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session was started with: the options of the open-terminal start that spawned it (recordLaunchLink in
// open-terminal-launch.ts), kept by session id for as long as the session has no transcript. A session whose CLI ended
// before it wrote one is started again as a new session (open-terminal.ts, shouldStartFresh), and a window that never
// started it (a session window it was popped out to, a project window, the main window after a reload) asks for its
// launch here (get-session-launch, ipc/sessions.ts), so that it starts again with its first prompt, its fork source and
// its worktree, not only with what the storage of the launches keeps (views/split/session-split.ts leaves the options
// of one launch out). It lives in memory: after a restart of the app, for a session that herdr-core kept running, the
// launch is gone, and the window falls back to that storage. It keeps the newest SESSION_LAUNCHES_MAX: past that, the
// launches of the sessions that have a transcript go first, as they are no longer asked for, and then the oldest.

type Options = Record<string, unknown>;

/** What a window is given: the options of the start that spawned the session (null when it was given none). */
export interface SessionLaunch {
  options: Options | null;
}

/** How many launches stay: the newest, as the storage of the launches in the renderer does. */
export const SESSION_LAUNCHES_MAX = 200;

export function createSessionLaunches() {
  const kept = new Map<string, Options | null>();

  /**
   * A session was spawned as a new one with `options`, as the window asked for it. The `launch` of a session that
   * another one started is not kept: it holds what only main may set (session-control.js), and is already recorded.
   * A start that gives no options leaves a launch kept before as it is: a window that brings the session back to
   * itself starts it with none, and that is not a new choice. `cached` says which sessions have a transcript.
   */
  function remember(sessionId: string, options: Options | null | undefined, cached: (sessionId: string) => unknown = () => null): void {
    const rest = { ...options };
    delete rest.launch;
    const given = Object.keys(rest).length > 0;
    if (!given && kept.has(sessionId)) return;
    // Set again, it is the newest.
    kept.delete(sessionId);
    kept.set(sessionId, given ? rest : null);
    // Past the cap: first the launches no one asks for any more, then the oldest.
    for (const id of kept.keys()) {
      if (kept.size <= SESSION_LAUNCHES_MAX) return;
      if (cached(id)) kept.delete(id);
    }
    for (const oldest of kept.keys()) {
      if (kept.size <= SESSION_LAUNCHES_MAX) break;
      kept.delete(oldest);
    }
  }

  /**
   * The launch of a session, or null: none was kept (it was never started by this run of the app) or the session has a
   * transcript by now (`cached` finds its row in the cache of the transcripts), which is where a resume goes from, and
   * then the launch is let go. A session that changed its id (codex's real one, a fork) wrote its transcript to do so,
   * and the launch kept under its first id is not asked for again.
   */
  function of(sessionId: unknown, cached: (sessionId: string) => unknown): SessionLaunch | null {
    if (typeof sessionId !== 'string' || !kept.has(sessionId)) return null;
    if (cached(sessionId)) {
      kept.delete(sessionId);
      return null;
    }
    return { options: kept.get(sessionId) ?? null };
  }

  return { remember, of };
}

/** The launches of this run of the app. */
export const sessionLaunches = createSessionLaunches();
