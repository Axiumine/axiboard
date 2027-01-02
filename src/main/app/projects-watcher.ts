// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude's projects folders (one for each account, claude-accounts.ts), watched
// with fs.watch: a transcript written or a
// folder added or removed refreshes that folder's sessions, after a waiting
// launch claimed its transcript and the transitions (a fork, an accepted plan)
// were found. Moved from main.js unchanged. main.js's state is read through
// `get` when the watcher starts, on each event and when the changes are
// flushed; main.js keeps its projectsWatcher, which the watcher is handed to,
// and a startProjectsWatcher function that hands over to this one, so a test
// may still call it on its vm.

import type * as PathModule from 'path';
import { claudeFolderPath } from '../claude-accounts';
import { attempt } from './steps';

interface Watcher {
  on(event: 'error', listener: (err: Error) => void): unknown;
  close(): void;
}

export interface ProjectsWatcherDeps {
  fs: {
    existsSync(target: string): boolean;
    mkdirSync?(target: string, options: { recursive: boolean }): unknown;
    readdirSync(target: string): string[];
    watch(target: string, options: { recursive: boolean }, listener: (eventType: string, filename: string | null) => void): Watcher;
  };
  path: Pick<typeof PathModule, 'join' | 'sep'>;
  PROJECTS_DIR: string;
  /** Every account's projects folder, PROJECTS_DIR first; only that one when left out. */
  claudeRoots?: () => string[];
  DEFAULT_HARNESS: string;
  harnessEnabled: (id: string) => boolean;
  claudeHarness: { listTranscripts(dir: string): string[] };
  hasPendingLaunches: () => boolean;
  resolvePendingLaunches: (candidates: string[]) => unknown;
  detectSessionTransitions: (folder: string) => unknown;
  refreshFolder: (folder: string) => unknown;
  notifyRendererProjectsChanged: (scope: string) => void;
  setProjectsWatcher(watcher: Watcher): void;
  setTimeout: (fn: () => void, ms: number) => NodeJS.Timeout;
  clearTimeout: (timer: NodeJS.Timeout) => void;
  console: Pick<Console, 'error'>;
}

type GetDeps = () => ProjectsWatcherDeps;

/**
 * The folder, under its root, that a change is about: only .jsonl changes and a top-level folder added or removed.
 * `filename` is relative, e.g. "folder-name/sessions-index.json" or "folder-name/abc.jsonl".
 */
function changedFolder(filename: string, separator: string): string | null {
  const parts = filename.split(separator);
  const folder = parts[0];
  if (!folder || folder === '.git') return null;
  return parts.length === 1 || filename.endsWith('.jsonl') ? folder : null;
}

/** Index the folders that changed, and tell the window. */
function flushChanges(get: GetDeps, pendingFolders: Set<string>): void {
  const { hasPendingLaunches, claudeHarness, PROJECTS_DIR, resolvePendingLaunches, fs, detectSessionTransitions, refreshFolder, notifyRendererProjectsChanged } = get();
  const folders = new Set(pendingFolders);
  pendingFolders.clear();

  // Claim a waiting fork's transcript before indexing it, so the renderer
  // learns the real id in the same beat the row appears. A Claude fork now
  // starts with its real id (--fork-session --session-id), so this only
  // serves forks that an older build started under a temporary id and
  // herdr-core kept running.
  if (hasPendingLaunches()) {
    const candidates: string[] = [];
    for (const folder of folders) {
      try {
        candidates.push(...claudeHarness.listTranscripts(claudeFolderPath(PROJECTS_DIR, folder)));
      } catch {
        // A folder that cannot be read has no transcript to claim; it is indexed below all the same.
      }
    }
    resolvePendingLaunches(candidates);
  }

  let changed = false;
  for (const folder of folders) {
    const folderPath = claudeFolderPath(PROJECTS_DIR, folder);
    if (fs.existsSync(folderPath)) {
      detectSessionTransitions(folder);
      refreshFolder(folder);
    } else refreshFolder(folder);
    changed = true;
  }

  if (changed) {
    // A transcript folder moved: sessions only, not the projects themselves.
    notifyRendererProjectsChanged('sessions');
  }
}

/** A pass waits for this long with no change, and no longer than the second while changes keep coming. */
const QUIET_MS = 500;
const LONGEST_MS = 2000;

/**
 * The listener of one root's watcher: what changed is gathered, and flushed half a second after the last change. A
 * session that writes all the time cannot put it off for ever: a new session of the same root is not in the lists, and
 * what it asks is not known, until it is indexed.
 */
function gatherChanges(get: GetDeps, keyOf: (name: string) => string): (eventType: string, filename: string | null) => void {
  const pendingFolders = new Set<string>();
  let debounceTimer: NodeJS.Timeout | null = null;
  let since = 0;
  const flush = (): void => {
    debounceTimer = null;
    flushChanges(get, pendingFolders);
  };
  return (_eventType, filename) => {
    const { path, setTimeout, clearTimeout, console } = get();
    if (!filename) return;
    const folder = changedFolder(filename, path.sep);
    if (folder === null) return;
    pendingFolders.add(keyOf(folder));
    if (debounceTimer) {
      // Put off long enough: the pass that waits is left to run.
      if (Date.now() - since >= LONGEST_MS) return;
      clearTimeout(debounceTimer);
    } else since = Date.now();
    debounceTimer = setTimeout(() => {
      attempt(console, 'projects-watch', 'the pass over the changed folders', flush);
    }, QUIET_MS);
  };
}

type Listener = ReturnType<typeof gatherChanges>;

function follow(get: GetDeps, root: string, listener: Listener): void {
  const deps = get();
  const { fs, console } = deps;
  try {
    const projectsWatcher = fs.watch(root, { recursive: true }, listener);
    deps.setProjectsWatcher(projectsWatcher);

    projectsWatcher.on('error', (err) => {
      console.error('Projects watcher error:', err);
    });
  } catch (err) {
    console.error('Failed to start projects watcher:', err);
  }
}

/** How often a default projects folder that is not there yet is looked for. */
const LOOK_MS = 4000;

/**
 * The default folder is not made here: a computer that never ran Claude has none until its first session. It is looked
 * for until it is there, then watched. Unwatched, its sessions would go by their terminals' titles, and their
 * conversations would not be indexed, until the next start.
 */
function awaitRoot(get: GetDeps, root: string, listener: Listener): void {
  const deps = get();
  let timer: NodeJS.Timeout;
  const wait = (): void => {
    timer = deps.setTimeout(() => {
      attempt(deps.console, 'projects-watch', 'the look for the projects folder', look);
    }, LOOK_MS);
    timer.unref();
  };
  const look = (): void => {
    const { fs } = get();
    if (!fs.existsSync(root)) {
      wait();
      return;
    }
    follow(get, root, listener);
    // What was written before it was watched sends no event: each folder there is counts as changed.
    for (const name of fs.readdirSync(root)) listener('rename', name);
  };
  wait();
  // Closed with the watchers (app/watch-boot.ts), which ends the look.
  deps.setProjectsWatcher({ on: () => undefined, close: () => deps.clearTimeout(timer) });
}

function watchRoot(get: GetDeps, root: string): void {
  const { fs, path, PROJECTS_DIR, harnessEnabled, DEFAULT_HARNESS } = get();
  // An account that has not written a conversation yet has no folder to watch.
  if (root !== PROJECTS_DIR && fs.mkdirSync) {
    try {
      fs.mkdirSync(root, { recursive: true });
    } catch {
      // One that cannot be made is not watched: it is looked for below.
    }
  }
  if (!harnessEnabled(DEFAULT_HARNESS)) return;
  // Another account's folders go by their whole path.
  const keyOf = (name: string): string => (root === PROJECTS_DIR ? name : path.join(root, name));
  const listener = gatherChanges(get, keyOf);
  if (fs.existsSync(root)) follow(get, root, listener);
  else awaitRoot(get, root, listener);
}

export function createProjectsWatcher(get: GetDeps) {
  function startProjectsWatcher(): void {
    const { PROJECTS_DIR, claudeRoots } = get();
    for (const root of claudeRoots ? claudeRoots() : [PROJECTS_DIR]) watchRoot(get, root);
  }

  return { startProjectsWatcher };
}
