// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files the viewer panels follow: each is watched once for every editor
// that has it open, and a change goes to the windows once the writes settle.
// A file replaced by a rename (git checkout, `sed -i`, an editor that writes
// beside the file and renames) leaves the old watch on a file that is gone:
// it is watched again once the new one is there. register() is called where
// main.js registered the handlers, and main.js's state is read through `get`
// when a window asks and when a file changes.

import type * as FsModule from 'fs';
import type * as PathModule from 'path';

type Watcher = Pick<FsModule.FSWatcher, 'close' | 'on'>;

export interface FileWatchDeps {
  path: Pick<typeof PathModule, 'resolve'>;
  fs: {
    watch(filename: string, listener: (eventType: string) => void): Watcher;
    existsSync(filename: string): boolean;
  };
  emit(channel: string, ...args: unknown[]): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  log: { error(...args: unknown[]): void };
}

/** One watched file: its watch (none while the file is gone), how many editors have it open, and what is waiting. */
interface Followed {
  watcher: Watcher | null;
  users: number;
  timer: unknown;
  /** A rename came: the watch sits on a file that may be gone. */
  replaced: boolean;
}

const SETTLE_MS = 300;

/** The watches: one for every file, however many editors have it open. */
class FileWatches {
  private readonly followed = new Map<string, Followed>(); // resolved path → what watches it
  private readonly get: () => FileWatchDeps;

  constructor(get: () => FileWatchDeps) {
    this.get = get;
  }

  /** Watches the path; throws when it cannot. */
  private attach(resolved: string, entry: Followed): void {
    const watcher = this.get().fs.watch(resolved, (eventType) => {
      // The events of a watch that was let go are not the file's any more.
      if (entry.watcher !== watcher) return;
      if (eventType === 'rename') entry.replaced = true;
      else if (eventType !== 'change') return;
      const { setTimeout, clearTimeout } = this.get();
      if (entry.timer) clearTimeout(entry.timer);
      entry.timer = setTimeout(() => this.settle(resolved, entry), SETTLE_MS);
    });
    watcher.on('error', (err) => {
      this.get().log.error('Watching a file failed', resolved, err.message);
      if (entry.watcher !== watcher) return;
      watcher.close();
      entry.watcher = null;
    });
    entry.watcher = watcher;
  }

  /** The writes have settled: tell the windows, after watching again a file that was replaced. */
  private settle(resolved: string, entry: Followed): void {
    const { fs, emit, log } = this.get();
    entry.timer = null;
    if (entry.replaced) {
      entry.replaced = false;
      entry.watcher?.close();
      entry.watcher = null;
      // A file that stays gone is not reported: there is nothing in it to show.
      if (!fs.existsSync(resolved)) return;
      try {
        this.attach(resolved, entry);
      } catch (err) {
        log.error('Watching a replaced file failed', resolved, (err as Error).message);
      }
    }
    emit('file-changed', resolved);
  }

  watch(resolved: string): { ok: boolean; error?: string } {
    try {
      const entry = this.followed.get(resolved);
      if (entry) {
        if (!entry.watcher) this.attach(resolved, entry);
        entry.users++;
        return { ok: true };
      }
      const created: Followed = { watcher: null, users: 1, timer: null, replaced: false };
      this.attach(resolved, created);
      this.followed.set(resolved, created);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: (err as Error).message };
    }
  }

  unwatch(resolved: string): { ok: true } {
    const entry = this.followed.get(resolved);
    if (!entry) return { ok: true };
    entry.users--;
    if (entry.users > 0) return { ok: true };
    // Nobody is left to hear it: neither the watch nor a change still waiting goes on.
    if (entry.timer) this.get().clearTimeout(entry.timer);
    entry.watcher?.close();
    this.followed.delete(resolved);
    return { ok: true };
  }
}

export function register(ipcMain: { handle(channel: string, listener: (...args: never[]) => unknown): unknown }, get: () => FileWatchDeps): void {
  const watches = new FileWatches(get);
  ipcMain.handle('watch-file', (_event: unknown, filePath: string) => watches.watch(get().path.resolve(filePath)));
  ipcMain.handle('unwatch-file', (_event: unknown, filePath: string) => watches.unwatch(get().path.resolve(filePath)));
}
