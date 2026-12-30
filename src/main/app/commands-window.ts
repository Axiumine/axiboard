// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The terminal's Commands palette in a window of its own: one window per
// session, which follows that session's state. Moved from main.js unchanged;
// createCommandsWindow is made where main.js had it, adds its sink and
// registers its handler there, and reads main.js's state through `get` when a
// page asks.

import type { BrowserWindow } from 'electron';
import { registerChatInsert } from './chat-insert-relay';
import { logLoad } from './page-load';
import type { PageWindowSpec } from './page-windows';
import { present } from '../../common/present';

interface CommandsWindowInfo {
  sessionId?: unknown;
  title?: unknown;
  [key: string]: unknown;
}

interface CommandsWindowDeps {
  bringForward: (win: BrowserWindow) => void;
  createPageWindow: (kind: string, spec: PageWindowSpec, options: { offset: number }) => BrowserWindow;
  appPaths: { page(name: string): string };
  mainWindow?: BrowserWindow | null;
}

const text = (value: unknown, max: number) => (typeof value === 'string' ? value.replace(/\s+/g, ' ').trim().slice(0, max) : '');

/** What the page is told of its session, in its address. The folder as it is: a path may have two spaces. */
function aboutSession(info: CommandsWindowInfo): Record<string, string> {
  const said = ['runtime', 'type', 'cli'].map((key) => [key, text(info[key], 40)] as const);
  return Object.fromEntries([...said, ['folder', typeof info.folder === 'string' ? info.folder : ''] as const].filter(([, value]) => value !== ''));
}

function createCommandsWindow(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, addSink: (sink: (channel: string, args: unknown[]) => void) => unknown, get: () => CommandsWindowDeps) {
  // --- The terminal's Commands palette in a window of its own ---
  // From the palette's window button (src/renderer/views/commands):
  // commands.html for one session, filling the window and kept open, above the
  // others until its pin says otherwise. A pick types into that session. The
  // same session's window comes forward; another session's opens a new one, a
  // little lower and to the right. Not opened again at the next start; they
  // close with the main window.
  const commandsWindows = new Map<string, BrowserWindow>(); // session id → BrowserWindow
  const COMMANDS_WINDOW_SPEC = { title: 'Commands', width: 760, height: 600, minWidth: 420, minHeight: 300, onTop: true };
  // What the palette's rules read of the session: whether its CLI works or waits for an answer.
  // And the installers of its last tab.
  const COMMANDS_WINDOW_EVENTS = new Set(['cli-busy-state', 'terminal-notification', 'command-catalog-updated', 'installers-changed']);

  addSink((channel: string, args: unknown[]) => {
    if (!COMMANDS_WINDOW_EVENTS.has(channel)) return;
    for (const win of commandsWindows.values()) if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  });

  function openCommandsWindow(info: CommandsWindowInfo | null | undefined): boolean {
    const { bringForward, createPageWindow, appPaths } = get();
    const sessionId = typeof info?.sessionId === 'string' ? info.sessionId.trim() : '';
    if (!sessionId) return false;
    const open = commandsWindows.get(sessionId);
    if (open && !open.isDestroyed()) {
      bringForward(open);
      return true;
    }
    const shown = present(info, 'session');
    const title = text(shown.title, 200);
    const win = createPageWindow('commands', { ...COMMANDS_WINDOW_SPEC, title: title ? `Commands · ${title}` : COMMANDS_WINDOW_SPEC.title }, { offset: 24 * commandsWindows.size });
    commandsWindows.set(sessionId, win);
    logLoad(win.loadFile(appPaths.page('commands.html'), { query: { session: sessionId, title, ...aboutSession(shown) } }), 'the commands window');
    win.on('closed', () => {
      if (commandsWindows.get(sessionId) === win) commandsWindows.delete(sessionId);
    });
    return true;
  }

  ipcMain.handle('open-commands-window', (_event: unknown, info: CommandsWindowInfo | null | undefined) => openCommandsWindow(info));

  // Its Insert, for a session the main window shows as a chat.
  const insertInChat = registerChatInsert(ipcMain, get);

  return { commandsWindows, openCommandsWindow, insertInChat };
}

Object.assign(module, { exports: { createCommandsWindow } }); // module.exports itself would be untyped (`any`)
