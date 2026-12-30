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
  saveToolWindowSettings: (kind: string, patch: { onTop: boolean }) => void;
}

const runs = (win: PinWindow, webContents: unknown): boolean => !win.isDestroyed() && win.webContents === webContents;

/** The key of the window the page runs in, among windows kept by a key; undefined when it is none of them. */
function keyOf(windows: Iterable<[string, PinWindow], unknown, unknown>, webContents: unknown): string | undefined {
  for (const [key, win] of windows) if (runs(win, webContents)) return key;
  return undefined;
}

function holds(windows: Iterable<PinWindow, unknown, unknown>, webContents: unknown): boolean {
  for (const win of windows) if (runs(win, webContents)) return true;
  return false;
}

/** The kind of the window the page runs in, among those listed with no kind of their own; null when it is none of them. */
function listedKind({ compareWindows, fileWindows, changesWindows, viewerFileWindows, webWindows }: WindowPinDeps, webContents: unknown): string | null {
  const listed: [Iterable<PinWindow, unknown, unknown>, string][] = [
    [compareWindows, 'git-compare'],
    [fileWindows, 'git-file'],
    [changesWindows?.values() ?? [], 'git-changes'],
    [viewerFileWindows, 'file'],
    [webWindows.keys(), 'web-page'],
  ];
  return listed.find(([windows]) => holds(windows, webContents))?.[1] ?? null;
}

export function createWindowPin(get: () => WindowPinDeps) {
  /** The kind of the tool window a page runs in ('project-git' for a project's Git tab), or null for the main window. */
  function toolWindowKindOf(webContents: unknown): string | null {
    const deps = get();
    const tool = keyOf(deps.toolWindows, webContents);
    if (tool !== undefined) return tool;
    const project = keyOf(deps.projectWindows, webContents);
    if (project !== undefined) return `project-${project.split('\n')[1]}`;
    const listed = listedKind(deps, webContents);
    if (listed) return listed;
    if (deps.sessionWindows.isSessionWindow(webContents)) return 'session';
    return holds(deps.commandsWindows.values(), webContents) ? 'commands' : null;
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
