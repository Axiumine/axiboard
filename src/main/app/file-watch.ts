// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files the viewer panels follow: each is watched once for every editor
// that has it open, and a change goes to the windows once the writes settle.
// A file replaced by a rename (git checkout, `sed -i`, an editor that writes
// beside the file and renames) leaves the old watch on a file that is gone:
// it is watched again once the new one is there. A file that is not there yet
// (git stash and pop, a branch switched and back) is looked for again a few
// times, then now and then, until it is back or nobody has it open. register()
// is called where main.js registered the handlers, and main.js's state is read
// through `get` when a window asks and when a file changes.

import type * as FsModule from 'fs';
import type * as PathModule from 'path';
import { messageIn } from '../../common/unknown-values';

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
  /** The change that is waiting to settle, or the next time to look for a file that is gone. */
  timer: unknown;
  /** A rename came: the watch sits on a file that may be gone. */
  replaced: boolean;
  /** The file was not there when the writes settled: it is looked for until it is back. */
  gone: boolean;
  /** How many times it was looked for since it went. */
  looked: number;
}

const SETTLE_MS = 300;
/** A file that is gone is looked for after each of these times (ms) ... */
const LOOK_AGAIN_MS = [500, 1000, 2000, 4000];
/** ... and then every this long (a stat of one path), until it is back or nobody has it open. */
const LOOKOUT_MS = 5000;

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
      const timers = this.get();
      if (entry.timer) timers.clearTimeout(entry.timer);
      entry.timer = timers.setTimeout(() => this.settle(resolved, entry), SETTLE_MS);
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
    const deps = this.get();
    entry.timer = null;
    if (entry.replaced) {
      entry.replaced = false;
      entry.watcher?.close();
      entry.watcher = null;
      // A file that is gone is not reported: there is nothing in it to show. It is looked for until it is back.
      if (!deps.fs.existsSync(resolved)) {
        entry.gone = true;
        entry.looked = 0;
        this.lookLater(resolved, entry);
        return;
      }
      this.reattach(resolved, entry);
    }
    deps.emit('file-changed', resolved);
  }

  /** Watches a file that was replaced, and logs when it cannot. */
  private reattach(resolved: string, entry: Followed): void {
    try {
      this.attach(resolved, entry);
    } catch (err) {
      this.get().log.error('Watching a replaced file failed', resolved, messageIn(err));
    }
  }

  /** Looks for the file that is gone after a time: a short one at first, then a longer one, for as long as somebody has it open. */
  private lookLater(resolved: string, entry: Followed): void {
    const wait = LOOK_AGAIN_MS.at(entry.looked) ?? LOOKOUT_MS;
    entry.timer = this.get().setTimeout(() => this.look(resolved, entry), wait);
  }

  /** Looks for the file that is gone: when it is back it is watched again and the windows are told. */
  private look(resolved: string, entry: Followed): void {
    const deps = this.get();
    entry.timer = null;
    if (!deps.fs.existsSync(resolved)) {
      entry.looked++;
      this.lookLater(resolved, entry);
      return;
    }
    entry.gone = false;
    this.reattach(resolved, entry);
    deps.emit('file-changed', resolved);
  }

  watch(resolved: string): { ok: boolean; error?: unknown } {
    try {
      const entry = this.followed.get(resolved);
      if (entry) {
        // A file that is gone is not watched now: it is looked for, and this editor hears it when it is back.
        if (!entry.watcher && !entry.gone) this.attach(resolved, entry);
        entry.users++;
        return { ok: true };
      }
      const created: Followed = { watcher: null, users: 1, timer: null, replaced: false, gone: false, looked: 0 };
      this.attach(resolved, created);
      this.followed.set(resolved, created);
      return { ok: true };
    } catch (err) {
      return { ok: false, error: messageIn(err) };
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
