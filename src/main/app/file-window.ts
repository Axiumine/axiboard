// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Any file in a window of its own, from a file's menu: the viewer page, which
// follows the file's changes. Moved from main.js unchanged; createFileWindow is
// made where main.js had it, adds its sink and registers its handler there, and
// reads main.js's state through `get` when a page asks.

import type { BrowserWindow } from 'electron';
import { logLoad } from './page-load';
import type * as PathModule from 'path';
import type { PageWindowSpec } from './page-windows';

export interface FileWindowDeps {
  openedFiles: { existingFilePath(filePath: unknown): string | null };
  createPageWindow(kind: string, spec: PageWindowSpec, options: { offset: number }): BrowserWindow;
  path: Pick<typeof PathModule, 'basename'>;
  appPaths: { page(name: string): string };
}

const FILE_WINDOW_SPEC = { title: 'File', width: 1000, height: 760, minWidth: 480, minHeight: 320, onTop: false };

/** The file windows, for the untitled ones among them (untitled-window.ts). */
export type FileWindows = Pick<ReturnType<typeof createFileWindow>, 'openWindow' | 'shows'>;

function bringForward(win: BrowserWindow): void {
  if (win.isMinimized()) win.restore();
  win.show();
  win.focus();
}

/** The editor reloads the file when it changes on disk (viewer-panel.js). */
function fileChangedSink(windows: ReadonlySet<BrowserWindow>): (channel: string, args: unknown[]) => void {
  return (channel, args) => {
    if (channel !== 'file-changed') return;
    for (const win of windows) if (!win.isDestroyed()) win.webContents.send(channel, ...args);
  };
}

export function createFileWindow(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, addSink: (sink: (channel: string, args: unknown[]) => void) => unknown, get: () => FileWindowDeps) {
  // --- Any file in a window of its own ---
  // A file dropped on the sidebar's "Open in new window" half (files-drop.js),
  // or popped out of the Files tab's editor: file-window.html, an editor for
  // that file alone, which can stay above the others with its pin. A new window
  // for each file, a little lower and to the right of the one before. Not
  // opened again at the next start; they close with the main window.
  const viewerFileWindows = new Set<BrowserWindow>();

  addSink(fileChangedSink(viewerFileWindows));

  // The file each window shows, for a file opened again from the system.
  const fileOf = new Map<BrowserWindow, string>();
  const shows = (win: BrowserWindow, file: string): void => {
    fileOf.set(win, file);
  };

  /** One more of these windows, its page told by `query` what to show. */
  function openWindow(title: string, query: Record<string, string>): BrowserWindow {
    const win = get().createPageWindow('file', { ...FILE_WINDOW_SPEC, title }, { offset: 24 * viewerFileWindows.size });
    viewerFileWindows.add(win);
    logLoad(win.loadFile(get().appPaths.page('file-window.html'), { query }), `the file window ${title}`);
    win.on('closed', () => {
      viewerFileWindows.delete(win);
      fileOf.delete(win);
    });
    return win;
  }

  /**
   * `reuse`: a window that already shows the file comes forward instead of a
   * new one (a file opened from the system again). A file popped out of the
   * editor always gets a window of its own.
   */
  function openFileWindow(filePath: unknown, { reuse = false }: { reuse?: boolean } = {}): boolean {
    const { openedFiles, path } = get();
    const file = openedFiles.existingFilePath(filePath);
    if (!file) return false;
    const shown = reuse ? [...fileOf].find(([win, shownFile]) => shownFile === file && !win.isDestroyed())?.[0] : undefined;
    if (shown) bringForward(shown);
    else shows(openWindow(path.basename(file), { file }), file);
    return true;
  }

  ipcMain.handle('open-file-window', (_event: unknown, filePath: unknown) => openFileWindow(filePath));

  return { viewerFileWindows, openFileWindow, openWindow, shows };
}
