// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Improve prompt window in a window of its own, and its handlers: the
// windows are prompt-improver-windows.js's, made here with the app's page
// window. Moved from main.js unchanged; createPromptImproverWindow is made
// where main.js had it and registers the handlers there. What it is given is
// what main.js gave at that line; main.js's state that comes later is read
// through `get` when it is used.

import type { BrowserWindow } from 'electron';
import { logLoad } from './page-load';
import type { PageWindowSpec } from './page-windows';
import type { ImproverWindow } from '../prompt-improver-windows';

interface PromptImproverWindows {
  open(state: unknown): unknown;
  take(token: unknown): unknown;
  apply(request: unknown): Promise<{ ok?: boolean; error?: string }>;
  applied(id: unknown, result: unknown): void;
}

export interface PromptImproverWindowMade {
  createPromptImproverWindows: (deps: { openWindow(request: { token: string; title?: string }): BrowserWindow; bringForward(win: ImproverWindow): void; mainWindow(sessionId: string): BrowserWindow | null }) => PromptImproverWindows;
  bringForward: (win: BrowserWindow) => void;
}

export interface PromptImproverWindowDeps {
  createPageWindow: (kind: string, spec: PageWindowSpec) => BrowserWindow;
  appPaths: { page(name: string): string };
  sessionWindows: { ownerWindow(sessionId: unknown): BrowserWindow | null | undefined };
  mainWindow: BrowserWindow | null;
}

export function createPromptImproverWindow(
  ipcMain: {
    handle(channel: string, listener: (...args: never[]) => unknown): unknown;
    on(channel: string, listener: (...args: never[]) => void): unknown;
  },
  { createPromptImproverWindows, bringForward }: PromptImproverWindowMade,
  get: () => PromptImproverWindowDeps,
) {
  // The Improve prompt window in a window of its own, for the session it was
  // opened for (prompt-improver-windows.js). Insert and Replace go to the window
  // that has the session's terminal (the main window, or the session's own
  // window: session-windows.js), and bring it forward.
  const PROMPT_IMPROVER_WINDOW_SPEC = { title: 'Improve prompt', width: 780, height: 660, minWidth: 460, minHeight: 360, onTop: false };
  const promptImproverWindows = createPromptImproverWindows({
    openWindow: ({ token, title }) => {
      const { createPageWindow, appPaths } = get();
      const win = createPageWindow('prompt-improver', { ...PROMPT_IMPROVER_WINDOW_SPEC, title: title ? `Improve prompt · ${title}` : PROMPT_IMPROVER_WINDOW_SPEC.title });
      logLoad(win.loadFile(appPaths.page('prompt-improver.html'), { query: { token } }), 'the prompt improver window');
      return win;
    },
    bringForward,
    mainWindow: (sessionId) => {
      const { sessionWindows, mainWindow } = get();
      return sessionWindows.ownerWindow(sessionId) || mainWindow;
    },
  });

  ipcMain.handle('open-prompt-improver-window', (_event: unknown, state: unknown) => promptImproverWindows.open(state));
  ipcMain.handle('get-prompt-improver-window-state', (_event: unknown, token: unknown) => promptImproverWindows.take(token));
  ipcMain.handle('apply-prompt-improvement', async (_event: unknown, request: { sessionId?: unknown } | null | undefined) => {
    const result = await promptImproverWindows.apply(request);
    // Read once the change is made: the main window may have gone meanwhile.
    const { sessionWindows, mainWindow } = get();
    const win = sessionWindows.ownerWindow(request?.sessionId) || mainWindow;
    if (result.ok && win && !win.isDestroyed()) bringForward(win);
    return result;
  });
  ipcMain.on('prompt-improver-applied', (_event: unknown, id: unknown, result: unknown) => {
    promptImproverWindows.applied(id, result);
  });

  return { promptImproverWindows };
}
