// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live session's terminal as a phone and a squad use it: the session by its
// id, the PTY's size when a phone fits it to its screen and gives it back, and
// the lines typed into a running session. Moved from main.js unchanged;
// main.js's state is read through `get` when they run.

import { resizePty, writePty } from './pty-guard';

interface IoSession {
  exited?: boolean;
  realSessionId?: string;
  remoteFit?: unknown;
  desktopSize?: { cols: number; rows: number };
  pty: { resize(cols: number, rows: number): void; write(data: string): void; cols?: number; rows?: number };
}

export interface RemoteTerminalsDeps<S extends IoSession = IoSession> {
  activeSessions: Map<string, S>;
  terminalFanout: { resized(session: S, cols: number, rows: number): void };
}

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

export interface TypeIntoSessionDeps {
  activeSessions: Map<string, IoSession>;
}

export function createTypeIntoSession(get: () => TypeIntoSessionDeps) {
  /** Type into the terminal of a running session, by its current id. */
  function typeIntoSession(id: string, data: string): void {
    const { activeSessions } = get();
    for (const [key, session] of activeSessions) {
      if (!session.exited && (session.realSessionId || key) === id) {
        writePty(session, data);
        return;
      }
    }
  }

  return { typeIntoSession };
}
