// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a window does with the terminal of a session it shows: it sizes the
// PTY, and lets go of it when it closes. Only the window that shows a session
// may (session-windows.js). Moved from main.js unchanged; register() is called
// where main.js registered the handlers, and main.js's state is read through
// `get` when a window asks.

import { isShell, type OtherCli } from '../../../shared/src/other-cli';
import { resizePty } from './pty-guard';

interface IpcEvent {
  sender?: unknown;
}

interface TerminalSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  otherCli?: OtherCli;
  rendererAttached?: boolean;
  firstResize?: boolean;
  desktopSize?: { cols: number; rows: number };
  _suppressBuffer?: boolean;
  pty: { resize(cols: number, rows: number): void; cols?: number; rows?: number };
}

export interface TerminalSizeDeps {
  activeSessions: Map<string, TerminalSession>;
  /** session-windows.ts reads its own part of the session it is handed. */
  sessionWindows: { mayControl(session: object | null, sender: unknown): boolean };
  terminalFanout: { resized(session: TerminalSession, cols: number, rows: number): void };
  setTimeout: (fn: () => void, ms: number) => unknown;
}

/** Gives the session's PTY the size of the window that shows it. */
function fit({ terminalFanout, setTimeout }: Pick<TerminalSizeDeps, 'terminalFanout' | 'setTimeout'>, session: TerminalSession, { cols, rows }: { cols: number; rows: number }): void {
  // The window's size, given back when a phone stops fitting the PTY to its own.
  session.desktopSize = { cols, rows };
  terminalFanout.resized(session, cols, rows);
  // For plain terminals, suppress buffering during resize to avoid
  // accumulating prompt redraws that pollute reattach replay
  if (isShell(session)) session._suppressBuffer = true;

  resizePty(session, cols, rows);

  if (isShell(session)) {
    setTimeout(() => {
      session._suppressBuffer = false;
    }, 200);
  }

  // First resize: nudge to force TUI redraw on reattach (skip for plain terminals — causes duplicate prompts)
  if (session.firstResize && !isShell(session)) {
    session.firstResize = false;
    setTimeout(() => {
      if (!resizePty(session, cols + 1, rows)) return;
      setTimeout(() => {
        resizePty(session, cols, rows);
      }, 50);
    }, 50);
  }
}

export function register(ipcMain: { on(channel: string, listener: (...args: never[]) => void): unknown }, get: () => TerminalSizeDeps): void {
  // --- IPC: terminal-resize (fire-and-forget) ---
  ipcMain.on('terminal-resize', (_event: IpcEvent | null, sessionId: string, cols: number, rows: number) => {
    const { activeSessions, sessionWindows, terminalFanout, setTimeout } = get();
    const session = activeSessions.get(sessionId);
    // Only the window that shows it sizes the PTY (session-windows.js).
    if (session && !sessionWindows.mayControl(session, _event?.sender || null)) return;
    if (session && !session.exited) fit({ terminalFanout, setTimeout }, session, { cols, rows });
  });

  // --- IPC: close-terminal ---
  ipcMain.on('close-terminal', (_event: IpcEvent | null, sessionId: string) => {
    const { activeSessions, sessionWindows } = get();
    const session = activeSessions.get(sessionId);
    // Only the window that shows it detaches it (session-windows.js).
    if (session && !sessionWindows.mayControl(session, _event?.sender || null)) return;
    if (session) {
      session.rendererAttached = false;
      if (session.exited) {
        activeSessions.delete(sessionId);
      }
    }
  });
}
