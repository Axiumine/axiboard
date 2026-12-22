// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions of every CLI but Claude, watched with fs.watch: a folder of
// transcripts by day (codex), its index of titles, or one database (OpenCode).
// Separate from Claude's projects watcher because the path shape is
// different: a codex event names <YYYY>/<MM>/<DD>/<file>. Moved from main.js
// unchanged; main.js's state is read through `get` when they start, on each
// event and when a pass runs.

import type * as PathModule from 'path';
import { attempt } from './steps';
import { saidBy, present } from '../../common/unknown-values';

interface Closable {
  close(): void;
}

interface Watcher extends Closable {
  on(event: 'error', listener: (err: Error) => void): unknown;
}

/** A CLI's sessions as the watchers read them (harnesses/). */
export interface WatchedHarness {
  id: string;
  folderPrefix: string | null;
  sessionsRoot(): string;
  folderPath(folder: string): string;
  listTranscripts(dir: string): string[];
  watchPaths?(): string[];
  titleIndexPath?(): string;
  readSessionTitles?(): unknown;
}

/** A CLI that keeps its sessions in one database, watched through its files. */
type DatabaseHarness = WatchedHarness & { watchPaths(): string[] };

function keepsDatabase(harness: WatchedHarness): harness is DatabaseHarness {
  return !!harness.watchPaths;
}

export interface HarnessWatchersDeps {
  fs: {
    existsSync(target: string): boolean;
    watch(target: string, listener: (eventType: string, filename: string | Buffer | null) => void): Watcher;
    watch(target: string, options: { recursive: boolean }, listener: (eventType: string, filename: string | null) => void): Watcher;
  };
  path: Pick<typeof PathModule, 'dirname' | 'basename' | 'sep'>;
  availableHarnesses(): WatchedHarness[];
  harnessEnabled(id: string): boolean;
  getHarnessForFolder(folder: string): WatchedHarness;
  hasPendingLaunches(): boolean;
  resolvePendingLaunches(candidates: string[], harnessId?: string): unknown;
  pendingLaunchTags(harness: WatchedHarness): string[];
  // Each module reads more of the harness than the watchers do: they hand on the one they were given.
  sessionCache: { changedFolders(harness: { id: string }): string[] };
  refreshFolder(folder: string): unknown;
  refreshHarnessTitles(harness: { id: string }): number;
  notifyRendererProjectsChanged(scope: string): void;
  opencodeTools: { checkMoves(): void };
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
}

export function createHarnessWatchers(get: () => HarnessWatchersDeps) {
  const harnessWatchers: Closable[] = [];

  function resolveHarnessFolderPath(folder: string): string {
    const { getHarnessForFolder } = get();
    const h = getHarnessForFolder(folder);
    return h.folderPath(h.folderPrefix ? folder.slice(h.folderPrefix.length) : folder);
  }

  function stopHarnessWatchers(): void {
    while (harnessWatchers.length) {
      try { present(harnessWatchers.pop(), 'watcher').close(); } catch {}
    }
  }

  /**
   * A CLI keeping its sessions in one database (OpenCode) is watched through that
   * file and its write-ahead log, in their directory so a database created or
   * replaced later is still seen. A write names no session, so each pass refreshes
   * the folders whose stamp moved. Throttled rather than debounced: the database
   * is written all through a turn, and a debounce would hold every update back
   * until the turn paused.
   */
  function startDatabaseWatcher(h: DatabaseHarness): void {
    const { path, fs, log } = get();
    const files = h.watchPaths();
    const dir = path.dirname(files[0]);
    if (!fs.existsSync(dir)) return;
    const names = new Set(files.map(f => path.basename(f)));
    let timer: unknown = null;

    function flush() {
      const { hasPendingLaunches, resolvePendingLaunches, pendingLaunchTags, sessionCache, log, refreshFolder, notifyRendererProjectsChanged, opencodeTools } = get();
      timer = null;
      // A launch waiting for its row is re-keyed before the row is listed, so the
      // window learns the session's id in the same beat it appears.
      if (hasPendingLaunches()) resolvePendingLaunches(pendingLaunchTags(h), h.id);
      let folders: string[] = [];
      try { folders = sessionCache.changedFolders(h); } catch (err) { log.error(`[harness-watch] ${h.id}:`, saidBy(err)); }
      for (const folder of folders) {
        try { refreshFolder(folder); } catch (err) { log.error('[harness-watch]', folder, saidBy(err)); }
      }
      if (folders.length) notifyRendererProjectsChanged('sessions');
      // An OpenCode session that moved gets its tools in its new folder.
      if (h.id === 'opencode') opencodeTools.checkMoves();
    }

    try {
      const watcher = fs.watch(dir, (_eventType, filename) => {
        const { setTimeout } = get();
        if (filename && !names.has(String(filename))) return;
        if (!timer) timer = setTimeout(() => { attempt(get().log, 'harness-watch', `the pass over ${h.id}`, flush); }, 1000);
      });
      watcher.on('error', (err) => log.error(`[harness-watch] ${h.id}:`, err.message));
      harnessWatchers.push(watcher);
      // Closing the watcher must not leave a pending pass behind.
      harnessWatchers.push({ close() { const { clearTimeout } = get(); if (timer) clearTimeout(timer); timer = null; } });
      log.info(`[harness-watch] watching ${h.id} at ${files[0]}`);
    } catch (err) {
      log.error(`[harness-watch] failed to watch ${h.id}:`, saidBy(err));
    }
  }

  function startHarnessWatchers(): void {
    const { availableHarnesses, harnessEnabled, fs, path, log } = get();
    for (const h of availableHarnesses()) {
      if (!h.folderPrefix) continue; // Claude's root is startProjectsWatcher's job
      if (!harnessEnabled(h.id)) continue;
      if (keepsDatabase(h)) { startDatabaseWatcher(h); continue; }
      const root = h.sessionsRoot();
      if (!fs.existsSync(root)) continue;

      const pendingFolders = new Set<string>();
      let debounceTimer: unknown = null;

      function flush() {
        const { hasPendingLaunches, resolvePendingLaunches, refreshFolder, log, refreshHarnessTitles, notifyRendererProjectsChanged } = get();
        debounceTimer = null;
        const folders = new Set(pendingFolders);
        pendingFolders.clear();

        // Claim transcripts before indexing them, so the renderer learns the real
        // session id in the same beat the row appears.
        if (hasPendingLaunches()) {
          const candidates: string[] = [];
          for (const folder of folders) {
            try { candidates.push(...h.listTranscripts(resolveHarnessFolderPath(folder))); } catch {}
          }
          resolvePendingLaunches(candidates);
        }

        for (const folder of folders) {
          try { refreshFolder(folder); } catch (err) { log.error('[harness-watch]', folder, saidBy(err)); }
        }
        const titlesChanged = refreshHarnessTitles(h);
        if (folders.size || titlesChanged) notifyRendererProjectsChanged('sessions');
      }

      try {
        const watcher = fs.watch(root, { recursive: true }, (_eventType, filename) => {
          const { path, setTimeout, clearTimeout } = get();
          if (!filename) return;
          const parts = filename.split(path.sep);
          // Transcripts sit at <YYYY>/<MM>/<DD>/<file>; anything shallower is a
          // directory being created, which the next file event will cover.
          if (parts.length < 4 || !parts[parts.length - 1].endsWith('.jsonl')) return;
          pendingFolders.add(h.folderPrefix + parts.slice(0, 3).join('/'));
          if (debounceTimer) clearTimeout(debounceTimer);
          debounceTimer = setTimeout(() => { attempt(get().log, 'harness-watch', `the pass over ${h.id}`, flush); }, 500);
        });
        watcher.on('error', (err) => log.error(`[harness-watch] ${h.id}:`, err.message));
        harnessWatchers.push(watcher);
        log.info(`[harness-watch] watching ${h.id} at ${root}`);
      } catch (err) {
        log.error(`[harness-watch] failed to watch ${h.id}:`, saidBy(err));
      }

      // Codex names live next to sessions/, not underneath it, so the recursive
      // transcript watcher above can never observe an auto-title or `/rename`.
      // Watch the containing directory so atomic replacement of the index is
      // handled as well as ordinary appends.
      if (h.titleIndexPath && h.readSessionTitles) {
        const indexPath = h.titleIndexPath();
        const indexDir = path.dirname(indexPath);
        const indexName = path.basename(indexPath);
        let titleTimer: unknown = null;
        try {
          const titleWatcher = fs.watch(indexDir, (_eventType, filename) => {
            const { setTimeout, clearTimeout } = get();
            if (filename && String(filename) !== indexName) return;
            if (titleTimer) clearTimeout(titleTimer);
            titleTimer = setTimeout(() => {
              const { refreshHarnessTitles, notifyRendererProjectsChanged, log } = get();
              titleTimer = null;
              attempt(log, 'harness-watch', `the titles of ${h.id}`, () => { if (refreshHarnessTitles(h)) notifyRendererProjectsChanged('sessions'); });
            }, 300);
          });
          titleWatcher.on('error', (err) => log.error(`[harness-title-watch] ${h.id}:`, err.message));
          harnessWatchers.push(titleWatcher);
          log.info(`[harness-title-watch] watching ${h.id} at ${indexPath}`);
        } catch (err) {
          log.error(`[harness-title-watch] failed to watch ${h.id}:`, saidBy(err));
        }
      }
    }
  }

  return { stopHarnessWatchers, startHarnessWatchers };
}
