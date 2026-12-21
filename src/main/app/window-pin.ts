// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The pin of a window of its own (tool-window.js in its page): which kind of
// window a page runs in, and the set-window-on-top handler that keeps it above
// the others and remembers the choice per kind. Moved from main.js unchanged;
// main.js's window collections are read through `get` when a page asks, so
// they may be declared after this is made.

interface PinWindow {
  isDestroyed(): boolean;
  webContents: unknown;
}

interface OnTopWindow {
  setAlwaysOnTop(value: boolean, level: 'floating'): void;
}

export interface WindowPinDeps {
  toolWindows: Map<string, PinWindow>;
  projectWindows: Map<string, PinWindow>;
  compareWindows: Set<PinWindow>;
  fileWindows: Set<PinWindow>;
  changesWindows?: Map<string, PinWindow>;
  viewerFileWindows: Set<PinWindow>;
  webWindows: Map<PinWindow, unknown>;
  commandsWindows: Map<string, PinWindow>;
  sessionWindows: { isSessionWindow(webContents: unknown): boolean };
  BrowserWindow: { fromWebContents(webContents: unknown): OnTopWindow | null | undefined };
  saveToolWindowSettings(kind: string, patch: { onTop: boolean }): void;
}

export function createWindowPin(get: () => WindowPinDeps) {
  /** The kind of the tool window a page runs in ('project-git' for a project's Git tab), or null for the main window. */
  function toolWindowKindOf(webContents: unknown): string | null {
    const { toolWindows, projectWindows, compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows, sessionWindows, commandsWindows } = get();
    for (const [kind, win] of toolWindows) if (!win.isDestroyed() && win.webContents === webContents) return kind;
    for (const [key, win] of projectWindows) if (!win.isDestroyed() && win.webContents === webContents) return `project-${key.split('\n')[1]}`;
    for (const win of compareWindows) if (!win.isDestroyed() && win.webContents === webContents) return 'git-compare';
    for (const win of fileWindows) if (!win.isDestroyed() && win.webContents === webContents) return 'git-file';
    for (const win of (changesWindows || new Map<string, PinWindow>()).values()) if (!win.isDestroyed() && win.webContents === webContents) return 'git-changes';
    for (const win of viewerFileWindows) if (!win.isDestroyed() && win.webContents === webContents) return 'file';
    for (const win of webWindows.keys()) if (!win.isDestroyed() && win.webContents === webContents) return 'web-page';
    if (sessionWindows.isSessionWindow(webContents)) return 'session';
    for (const win of commandsWindows.values()) if (!win.isDestroyed() && win.webContents === webContents) return 'commands';
    return null;
  }

  /** ipcMain.handle('set-window-on-top', setWindowOnTop) */
  function setWindowOnTop(event: { sender: unknown }, onTop: unknown): boolean {
    const { BrowserWindow, saveToolWindowSettings } = get();
    const kind = toolWindowKindOf(event.sender);
    const win = kind && BrowserWindow.fromWebContents(event.sender);
    if (!kind || !win) return false;
    const value = !!onTop;
    win.setAlwaysOnTop(value, 'floating');
    // A session's window keeps its pin to itself (session-windows.js): the next one opens unpinned.
    if (kind !== 'session') saveToolWindowSettings(kind, { onTop: value });
    return value;
  }

  return { toolWindowKindOf, setWindowOnTop };
}
