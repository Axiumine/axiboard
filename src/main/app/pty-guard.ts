// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window, a phone or a squad does to a session's PTY while its program
// may be ending. node-pty throws when it is written or resized after that, and
// a throw in an ipcMain listener or a timer is an uncaught exception of the main
// process. These are the one place that says so and goes on.
import { messageIn } from '../../common/unknown-values';

/** The session's PTY, as written to. */
interface WritableSession {
  pty: { write(data: string): void };
}

/** The session's PTY, as resized. */
interface ResizableSession {
  pty: { resize(cols: number, rows: number): void };
}

/** Run one call on a PTY; false, with the reason said, when it throws. */
function attempt(what: string, run: () => void): boolean {
  try {
    run();
    return true;
  } catch (err) {
    console.warn(`[pty] ${what} failed, its program may have just ended`, messageIn(err));
    return false;
  }
}

/** Write to the session's PTY. False when the PTY refused it. */
export function writePty(session: WritableSession, data: string): boolean {
  return attempt('write', () => session.pty.write(data));
}

/** Resize the session's PTY. False when the PTY refused it. */
export function resizePty(session: ResizableSession, cols: number, rows: number): boolean {
  return attempt('resize', () => session.pty.resize(cols, rows));
}
