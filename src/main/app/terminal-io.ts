// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live session's terminal as a phone and a squad use it: the session by its
// id, the PTY's size when a phone fits it to its screen and gives it back, and
// the lines typed into a running session. Moved from main.js unchanged;
// main.js's state is read through `get` when they run.

import { isShell, type OtherCli } from '../../../shared/src/other-cli';
import { resizePty, writePty } from './pty-guard';

interface IoSession {
  exited?: boolean;
  realSessionId?: string;
  remoteFit?: unknown;
  desktopSize?: { cols: number; rows: number };
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  /** No window has sized it since it was started or picked up (terminal-size.ts). */
  firstResize?: boolean;
  /** Its program was asked to draw its screen again for a phone. */
  drawnForRemote?: boolean;
  pty: { resize(cols: number, rows: number): void; write(data: string): void; cols?: number; rows?: number };
}

export interface RemoteTerminalsDeps<S extends IoSession = IoSession> {
  activeSessions: Map<string, S>;
  terminalFanout: { resized(session: S, cols: number, rows: number): void };
}

/** How long before the program is asked to draw again, and how long its terminal is a column wider: a window's times (terminal-size.ts). */
const DRAW_AGAIN_MS = 50;

export function createRemoteTerminals<S extends IoSession>(get: () => RemoteTerminalsDeps<S>) {
  /** A live session, by the id the caller has for it. */
  function liveSession(sessionId: string): S | null {
    const { activeSessions } = get();
    const session = activeSessions.get(sessionId);
    return session && !session.exited ? session : null;
  }

  /**
   * Resize a PTY for a phone. Unlike a window resize, this does not stop
   * buffering for a moment: the phone often types right after, and that
   * output must reach the replay; a redrawn prompt in it is the lesser harm.
   */
  function resizeForRemote(session: S, cols: number, rows: number): void {
    const { terminalFanout } = get();
    // No window has said its size yet: the one it has is what the phone gives back.
    const { cols: ownCols, rows: ownRows } = session.pty;
    if (ownCols && ownRows) session.desktopSize ??= { cols: ownCols, rows: ownRows };
    resizePty(session, cols, rows);
    terminalFanout.resized(session, cols, rows);
  }

  /** Give a PTY the window's size back, if this phone had fitted it to its screen. */
  function releaseRemoteFit(session: S, client: unknown): { cols: number; rows: number } | null {
    if (session.remoteFit !== client) return null;
    session.remoteFit = null;
    const { cols, rows } = session.desktopSize || { cols: 120, rows: 30 };
    resizeForRemote(session, cols, rows);
    return { cols, rows };
  }

  return { liveSession, resizeForRemote, releaseRemoteFit };
}

/**
 * A phone opens a session that no window has shown since it was picked up: what was kept of its screen may be old, or
 * nothing, and the program draws it whole only when its terminal changes size. The first window that shows it does the
 * same (terminal-size.ts), and still will.
 */
export function drawForRemote(session: IoSession): void {
  const { cols, rows } = session.pty;
  if (!session.firstResize || isShell(session) || session.drawnForRemote || !cols || !rows) return;
  session.drawnForRemote = true;
  setTimeout(() => {
    // Sized meanwhile, by a window or a phone: that draws it.
    if (session.exited || session.pty.cols !== cols || !resizePty(session, cols + 1, rows)) return;
    setTimeout(() => {
      if (session.pty.cols === cols + 1) resizePty(session, cols, rows);
    }, DRAW_AGAIN_MS);
  }, DRAW_AGAIN_MS);
}

export interface TypeIntoSessionDeps {
  activeSessions: Map<string, IoSession>;
}

/** A running session by its current id. */
export function liveSessionOf(activeSessions: TypeIntoSessionDeps['activeSessions'], id: string): IoSession | null {
  for (const [key, session] of activeSessions) if (!session.exited && (session.realSessionId || key) === id) return session;
  return null;
}

export function createTypeIntoSession(get: () => TypeIntoSessionDeps) {
  /** Type into the terminal of a running session, by its current id. */
  function typeIntoSession(id: string, data: string): void {
    const session = liveSessionOf(get().activeSessions, id);
    if (session) writePty(session, data);
  }

  return { typeIntoSession };
}
