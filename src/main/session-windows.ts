// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-windows.js — a session shown in a window of its own.
//
// The window is index.html?sessionWindow=<id> (src/renderer/views/session-window/session-window.ts),
// opened from the main window. Each live session has an owner, the window
// whose xterm shows it: `session.owner` is null for the main window, or the
// webContents id of a session window. It is kept on the session object, so it
// follows a re-key (Codex's real id, a fork) by itself. A window that is gone
// counts as the main window.
//
// - A session's terminal output and its IDE events go only to its owner; the
//   main window's sink (main.js) skips them when that is not the main window.
// - A session window gets a few other events (SESSION_WINDOW_EVENTS); never
//   schedule-due (the schedule would run twice), the updater or remote-*.
// - Whichever window reattaches a session (open-terminal) takes it, and the
//   replay goes to that window in the same step, so no output comes in
//   between. A remote call (no window) leaves the owner as it is. The replay
//   ends with `terminal-replayed (sessionId)`, on the same path as its chunks:
//   open-terminal's answer can come before them, and the window holds its
//   terminal's replies to the queries in the replay until it has read them all
//   (src/renderer/views/session-window/session-window.ts).
// - Only the owner resizes or detaches the PTY; a remote call still may.
// - A closed session window leaves its sessions RETURNING: their output goes
//   to nobody until the main window reattaches them, and that replay brings it.
// - The windows open at a quit come back at the next start (app/open-windows.ts)
//   with those of their sessions that herdr-core kept running: describe() says
//   what is kept of them, openAgain() opens one.
// - `session-owner-changed (sessionId, ownerKind, mine)` tells each window
//   where a session is now: ownerKind 'main', 'window' or 'returning', and
//   whether the window that receives it is the owner.

import type { WebContents } from 'electron';
import { handle } from '../common/ipc/handle';
import type { HandleTarget } from '../common/ipc/handle';
import type { OpenSessionWindow } from './window-restore';
import { RETURNING, ROUTED_CHANNELS, SESSION_WINDOW_EVENTS, SESSION_WINDOW_SPEC, live } from './session-windows-base';
import type { KeptWindow, SessionWindowEntry, SessionWindowList, SessionWindowsDeps, WindowedSession } from './session-windows-base';
import { createWindowLookup } from './session-windows-lookup';
import { createWindowOwnership } from './session-windows-ownership';
import { createWindowSinks } from './session-windows-sinks';
import { createWindowOpener } from './session-windows-opening';
import { createWindowRequests } from './session-windows-requests';

export { RETURNING };
/** @public The tests read these from here, by a path knip does not follow. */
export { ROUTED_CHANNELS, SESSION_WINDOW_EVENTS, SESSION_WINDOW_SPEC };
export type { SessionWindowsDeps, WindowedSession };

/** A window with its sessions that still run, the one it was opened for first; that one alone when it has taken none yet. */
function describeWindow({ sessionId, scope, win }: SessionWindowEntry, sessions: Map<string, WindowedSession>, idOf: (session: WindowedSession) => string | null): OpenSessionWindow {
  const ids = [...new Set(sessions.values())]
    .filter((s) => s.owner === win.webContents.id && !s.exited)
    .map((s) => idOf(s))
    .filter((id) => id !== null);
  ids.sort((a, b) => Number(b === sessionId) - Number(a === sessionId));
  return { win, scope, sessionIds: ids.length ? ids : [sessionId] };
}

/**
 * deps, all required:
 *   createPageWindow(kind, spec, { bounds }) → a BrowserWindow (main.js)
 *   getMainWindow()                          the main window, or null
 *   activeSessions                           main's Map of live sessions
 *   sessionNotices                           session-notices.js: what a window shows counts as seen
 *   emit(channel, ...args)                   broadcast.js
 *   bringForward(win)                        shows a window again (main.js)
 *   changed()                                a window opened, closed or took a session (app/open-windows.ts)
 *   quitting()                               the app is quitting: its windows close to come back, so the main window,
 *                                            still open for a moment, is not told to take their sessions and panes
 *   log                                      { error }
 */
export function createSessionWindows(deps: SessionWindowsDeps) {
  const windows: SessionWindowList = new Map(); // webContents id → { win, sessionId (opened for), adopted }
  const lookup = createWindowLookup(deps, windows);
  const { sessionFor, idOf, ownerOf, ownerWindow, windowFor, isSessionWindow, mayControl } = lookup;
  const { takeOwnership, reattach, onClosed } = createWindowOwnership(deps, windows, lookup);
  const { routesAway, windowSink } = createWindowSinks(windows, lookup);
  const open = createWindowOpener(deps, { windows, lookup, onClosed });
  const { run, move, viewing } = createWindowRequests(deps.sessionNotices, windows, lookup);

  /** The open windows as the next start opens them again. */
  const describe = (): OpenSessionWindow[] => [...windows.values()].filter((e) => live(e.win)).map((e) => describeWindow(e, deps.activeSessions, idOf));
  const runs = (sessionId: string): boolean => sessionFor(sessionId)?.exited === false;

  function focus(sessionId: unknown): boolean {
    const win = windowFor(sessionId);
    if (!win) return false;
    deps.bringForward(win);
    return true;
  }

  function close(sessionId: unknown): boolean {
    const win = windowFor(sessionId);
    if (!win) return false;
    win.close();
    return true;
  }

  /** With the main window. */
  function closeAll(): void {
    for (const { win } of [...windows.values()]) if (!win.isDestroyed()) win.close();
  }

  return { ownerOf, ownerWindow, windowFor, isSessionWindow, takeOwnership, reattach, mayControl, routesAway, windowSink, open, openAgain: (kept: KeptWindow) => open(kept.sessionIds?.[0], kept), describe, runs, focus, close, closeAll, onClosed, run, move, viewing };
}

/**
 * get-session-owners: the sessions session windows own now, by the id the
 * windows know them by. A main window that was loaded again asks, so it shows
 * them as being in their windows instead of taking them back.
 */
export function registerSessionOwners(
  ipcMain: HandleTarget,
  {
    activeSessions,
    sessionWindows,
  }: {
    activeSessions: Map<string, WindowedSession>;
    sessionWindows: { ownerOf(session: WindowedSession): WebContents | typeof RETURNING | null };
  },
): void {
  handle(ipcMain, 'getSessionOwners', () =>
    [...activeSessions].flatMap(([key, session]) => {
      const owner = sessionWindows.ownerOf(session);
      return owner && owner !== RETURNING ? [session.realSessionId || key] : [];
    }),
  );
}
