// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files the viewer panels follow: each is watched once for every editor
// that has it open, and a change goes to the windows once the writes settle.
// Moved from main.js unchanged; register() is called where main.js registered
// the handlers, and main.js's state is read through `get` when a window asks
// and when a file changes.

import type * as FsModule from 'fs';
import type * as PathModule from 'path';

export interface FileWatchDeps {
  path: Pick<typeof PathModule, 'resolve'>;
  fs: { watch(filename: string, listener: (eventType: string) => void): Pick<FsModule.FSWatcher, 'close'> };
  emit(channel: string, ...args: unknown[]): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => FileWatchDeps): void {
  const fileWatchers = new Map<string, Pick<FsModule.FSWatcher, 'close'>>(); // filePath → FSWatcher
  // How many editors watch each: one closing a file leaves it watched for the others.
  const fileWatcherUsers = new Map<string, number>();

  ipcMain.handle('watch-file', (_event: unknown, filePath: string) => {
    const { path, fs } = get();
    const resolved = path.resolve(filePath);
    if (fileWatchers.has(resolved)) {
      fileWatcherUsers.set(resolved, (fileWatcherUsers.get(resolved) || 1) + 1);
      return { ok: true };
    }
    try {
      let debounce: unknown = null;
      const watcher = fs.watch(resolved, (eventType) => {
        const { emit, setTimeout, clearTimeout } = get();
        if (eventType !== 'change') return;
        if (debounce) clearTimeout(debounce);
        debounce = setTimeout(() => emit('file-changed', resolved), 300);
      });
      fileWatchers.set(resolved, watcher);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  });

  ipcMain.handle('unwatch-file', (_event: unknown, filePath: string) => {
    const { path } = get();
    const resolved = path.resolve(filePath);
    const watcher = fileWatchers.get(resolved);
    if (watcher) {
      const users = (fileWatcherUsers.get(resolved) || 1) - 1;
      if (users > 0) {
        fileWatcherUsers.set(resolved, users);
      } else {
        watcher.close();
        fileWatchers.delete(resolved);
        fileWatcherUsers.delete(resolved);
      }
    }
    return { ok: true };
  });
}
