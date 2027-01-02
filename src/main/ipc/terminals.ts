// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminals' IPC handlers: the running terminals, the terminal engine and
// what is typed into a session's terminal. Moved from main.js unchanged.
// register() is called where main.js registered the first of them; main.js's
// state is read through `ctx`'s getters when a window asks (its lets where
// the handler reads them).

import { claimForMessage } from '../app/prompt-claim';
import { unseenByPhone } from '../app/prompt-line';
import { writePty } from '../app/pty-guard';

/** The two methods of Electron's ipcMain that register uses. */
interface IpcMainLike {
  handle(channel: string, listener: (...args: never[]) => unknown): unknown;
  on(channel: string, listener: (...args: never[]) => unknown): unknown;
}

/** A session in main.js's activeSessions, as these handlers read it. */
interface ActiveSession {
  exited?: boolean;
  isPlainTerminal?: boolean;
  projectPath?: string;
  projectId?: string | null;
  trackId?: string | null;
  realSessionId?: string;
  pty: { write(data: string): void };
}

/** A plain terminal for the renderer to restore. */
interface ActiveTerminal {
  sessionId: string;
  projectPath?: string | undefined;
  projectId: string | null;
  trackId: string | null;
}

export interface TerminalsDeps {
  activeSessions: Map<string, ActiveSession>;
  sessionsReady: Promise<unknown>;
  squadDelivery: { onUserInput(sessionId: string, data: string): void };
  terminalEngineStatus: unknown;
}

export function register(ipcMain: IpcMainLike, ctx: TerminalsDeps): void {
  // --- IPC: get-active-terminals --- (plain terminal sessions for renderer restore)
  ipcMain.handle('get-active-terminals', async () => {
    const { activeSessions } = ctx;
    await ctx.sessionsReady;
    const terminals: ActiveTerminal[] = [];
    for (const [sessionId, session] of activeSessions) {
      if (!session.exited && session.isPlainTerminal) {
        terminals.push({
          sessionId,
          projectPath: session.projectPath,
          projectId: session.projectId || null,
          trackId: session.trackId || null,
        });
      }
    }
    return terminals;
  });

  ipcMain.handle('get-terminal-engine', () => ctx.terminalEngineStatus);

  // --- IPC: claim-prompt (a Chat, before it types a message: app/prompt-claim.ts) ---
  ipcMain.handle('claim-prompt', (_event: unknown, sessionId: unknown, seen: unknown, drop: unknown) => claimForMessage(ctx, sessionId, seen, drop));

  // --- IPC: terminal-input (fire-and-forget) ---
  // `phone`: the paired phone it comes from (remote-api.ts); a window's and the terminal interface's have none.
  ipcMain.on('terminal-input', (_event: unknown, sessionId: string, data: string, phone?: unknown) => {
    const { activeSessions, squadDelivery } = ctx;
    const session = activeSessions.get(sessionId);
    if (!session || session.exited) return;
    const why = phone === undefined ? null : unseenByPhone(session, data, phone);
    // Said to the phone as a refusal; nothing is typed.
    if (why) throw new Error(why);
    if (writePty(session, data)) {
      // What the user types may hold a squad's wake line (squad-delivery.js).
      squadDelivery.onUserInput(session.realSessionId || sessionId, data);
    }
  });
}
