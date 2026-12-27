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

/** The name an event of fs.watch gives, when it gives one. */
type ChangedName = string | Buffer | null;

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
    watch(target: string, listener: (eventType: string, filename: ChangedName) => void): Watcher;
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

type GetDeps = () => HarnessWatchersDeps;

/** A CLI whose transcripts are in folders of its own. */
type FolderHarness = WatchedHarness & { folderPrefix: string };

function hasFolders(harness: WatchedHarness): harness is FolderHarness {
  return !!harness.folderPrefix;
}

function folderPathOf(get: GetDeps, folder: string): string {
  const h = get().getHarnessForFolder(folder);
  return h.folderPath(h.folderPrefix ? folder.slice(h.folderPrefix.length) : folder);
}

function refreshOne(deps: HarnessWatchersDeps, folder: string): void {
  try {
    deps.refreshFolder(folder);
  } catch (err) {
    deps.log.error('[harness-watch]', folder, saidBy(err));
  }
}

/** One pass over the sessions of a database CLI. */
function refreshDatabase(deps: HarnessWatchersDeps, h: DatabaseHarness): void {
  const { sessionCache, log, opencodeTools } = deps;
  // A launch waiting for its row is re-keyed before the row is listed, so the
  // window learns the session's id in the same beat it appears.
  if (deps.hasPendingLaunches()) deps.resolvePendingLaunches(deps.pendingLaunchTags(h), h.id);
  let folders: string[] = [];
  try {
    folders = sessionCache.changedFolders(h);
  } catch (err) {
    log.error(`[harness-watch] ${h.id}:`, saidBy(err));
  }
  for (const folder of folders) refreshOne(deps, folder);
  if (folders.length) deps.notifyRendererProjectsChanged('sessions');
  // An OpenCode session that moved gets its tools in its new folder.
  if (h.id === 'opencode') opencodeTools.checkMoves();
}

/**
 * The events of a database CLI's watcher, and what ends them. Throttled rather than debounced: the database is
 * written all through a turn, and a debounce would hold every update back until the turn paused.
 */
function databaseEvents(get: GetDeps, h: DatabaseHarness, names: ReadonlySet<string>) {
  let timer: unknown = null;
  const flush = (): void => {
    timer = null;
    refreshDatabase(get(), h);
  };
  return {
    changed: (_eventType: string, filename: ChangedName): void => {
      const deps = get();
      if (filename && !names.has(String(filename))) return;
      if (!timer)
        timer = deps.setTimeout(() => {
          attempt(get().log, 'harness-watch', `the pass over ${h.id}`, flush);
        }, 1000);
    },
    // Closing the watcher must not leave a pending pass behind.
    close: (): void => {
      const deps = get();
      if (timer) deps.clearTimeout(timer);
      timer = null;
    },
  };
}

/**
 * A CLI keeping its sessions in one database (OpenCode) is watched through that
 * file and its write-ahead log, in their directory so a database created or
 * replaced later is still seen. A write names no session, so each pass refreshes
 * the folders whose stamp moved.
 */
function startDatabaseWatcher(get: GetDeps, watchers: Closable[], h: DatabaseHarness): void {
  const { path, fs, log } = get();
  const files = h.watchPaths();
  const dir = path.dirname(present(files[0], 'database file'));
  if (!fs.existsSync(dir)) return;
  const events = databaseEvents(get, h, new Set(files.map((f) => path.basename(f))));

  try {
    const watcher = fs.watch(dir, events.changed);
    watcher.on('error', (err) => log.error(`[harness-watch] ${h.id}:`, err.message));
    watchers.push(watcher, { close: events.close });
    log.info(`[harness-watch] watching ${h.id} at ${files[0]}`);
  } catch (err) {
    log.error(`[harness-watch] failed to watch ${h.id}:`, saidBy(err));
  }
}

/** One pass over the folders of a CLI whose transcripts changed. */
function refreshTranscripts(get: GetDeps, h: FolderHarness, pendingFolders: Set<string>): void {
  const deps = get();
  const folders = new Set(pendingFolders);
  pendingFolders.clear();

  // Claim transcripts before indexing them, so the renderer learns the real
  // session id in the same beat the row appears.
  if (deps.hasPendingLaunches()) {
    const candidates: string[] = [];
    for (const folder of folders) {
      try {
        candidates.push(...h.listTranscripts(folderPathOf(get, folder)));
      } catch {
        // A folder that cannot be listed has no transcript to claim.
      }
    }
    deps.resolvePendingLaunches(candidates);
  }

  for (const folder of folders) refreshOne(deps, folder);
  const titlesChanged = deps.refreshHarnessTitles(h);
  if (folders.size || titlesChanged) deps.notifyRendererProjectsChanged('sessions');
}

/** The listener of a CLI's transcript folders: what changed is gathered, and flushed half a second after the last change. */
function transcriptEvents(get: GetDeps, h: FolderHarness): (eventType: string, filename: string | null) => void {
  const pendingFolders = new Set<string>();
  let debounceTimer: unknown = null;
  const flush = (): void => {
    debounceTimer = null;
    refreshTranscripts(get, h, pendingFolders);
  };
  return (_eventType, filename) => {
    const deps = get();
    if (!filename) return;
    const parts = filename.split(deps.path.sep);
    // Transcripts sit at <YYYY>/<MM>/<DD>/<file>; anything shallower is a
    // directory being created, which the next file event will cover.
    if (parts.length < 4 || !filename.endsWith('.jsonl')) return;
    pendingFolders.add(h.folderPrefix + parts.slice(0, 3).join('/'));
    if (debounceTimer) deps.clearTimeout(debounceTimer);
    debounceTimer = deps.setTimeout(() => {
      attempt(get().log, 'harness-watch', `the pass over ${h.id}`, flush);
    }, 500);
  };
}

function watchTranscripts(get: GetDeps, watchers: Closable[], h: FolderHarness, root: string): void {
  const { fs, log } = get();
  try {
    const watcher = fs.watch(root, { recursive: true }, transcriptEvents(get, h));
    watcher.on('error', (err) => log.error(`[harness-watch] ${h.id}:`, err.message));
    watchers.push(watcher);
    log.info(`[harness-watch] watching ${h.id} at ${root}`);
  } catch (err) {
    log.error(`[harness-watch] failed to watch ${h.id}:`, saidBy(err));
  }
}

/** The listener of the folder that holds a CLI's index of titles. */
function titleEvents(get: GetDeps, h: WatchedHarness, indexName: string): (eventType: string, filename: ChangedName) => void {
  let titleTimer: unknown = null;
  const flush = (): void => {
    const deps = get();
    titleTimer = null;
    attempt(deps.log, 'harness-watch', `the titles of ${h.id}`, () => {
      if (deps.refreshHarnessTitles(h)) deps.notifyRendererProjectsChanged('sessions');
    });
  };
  return (_eventType, filename) => {
    const deps = get();
    if (filename && String(filename) !== indexName) return;
    if (titleTimer) deps.clearTimeout(titleTimer);
    titleTimer = deps.setTimeout(flush, 300);
  };
}

/**
 * Codex names live next to sessions/, not underneath it, so the recursive
 * transcript watcher can never observe an auto-title or `/rename`. Watch the
 * containing directory so atomic replacement of the index is handled as well as
 * ordinary appends.
 */
function watchTitles(get: GetDeps, watchers: Closable[], h: WatchedHarness): void {
  if (!h.titleIndexPath || !h.readSessionTitles) return;
  const { fs, path, log } = get();
  const indexPath = h.titleIndexPath();
  const indexDir = path.dirname(indexPath);
  const indexName = path.basename(indexPath);
  try {
    const titleWatcher = fs.watch(indexDir, titleEvents(get, h, indexName));
    titleWatcher.on('error', (err) => log.error(`[harness-title-watch] ${h.id}:`, err.message));
    watchers.push(titleWatcher);
    log.info(`[harness-title-watch] watching ${h.id} at ${indexPath}`);
  } catch (err) {
    log.error(`[harness-title-watch] failed to watch ${h.id}:`, saidBy(err));
  }
}

function startHarnessWatcher(get: GetDeps, watchers: Closable[], h: WatchedHarness): void {
  if (!hasFolders(h)) return; // Claude's root is startProjectsWatcher's job
  const deps = get();
  if (!deps.harnessEnabled(h.id)) return;
  if (keepsDatabase(h)) {
    startDatabaseWatcher(get, watchers, h);
    return;
  }
  const root = h.sessionsRoot();
  if (!deps.fs.existsSync(root)) return;
  watchTranscripts(get, watchers, h, root);
  watchTitles(get, watchers, h);
}

function startHarnessWatchers(get: GetDeps, watchers: Closable[]): void {
  for (const h of get().availableHarnesses()) startHarnessWatcher(get, watchers, h);
}

export function createHarnessWatchers(get: GetDeps) {
  const harnessWatchers: Closable[] = [];

  function stopHarnessWatchers(): void {
    while (harnessWatchers.length) {
      try {
        present(harnessWatchers.pop(), 'watcher').close();
      } catch {
        // A watcher that cannot close is already gone.
      }
    }
  }

  return { stopHarnessWatchers, startHarnessWatchers: (): void => startHarnessWatchers(get, harnessWatchers) };
}
