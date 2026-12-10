// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Claude's projects folder, watched with fs.watch: a transcript written or a
// folder added or removed refreshes that folder's sessions, after a waiting
// launch claimed its transcript and the transitions (a fork, an accepted plan)
// were found. Moved from main.js unchanged. main.js's state is read through
// `get` when the watcher starts, on each event and when the changes are
// flushed; main.js keeps its projectsWatcher, which the watcher is handed to,
// and a startProjectsWatcher function that hands over to this one, so a test
// may still call it on its vm.

import type * as PathModule from 'path';

interface Watcher {
  on(event: 'error', listener: (err: Error) => void): unknown;
}

export interface ProjectsWatcherDeps {
  fs: {
    existsSync(target: string): boolean;
    watch(target: string, options: { recursive: boolean }, listener: (eventType: string, filename: string | null) => void): Watcher;
  };
  path: Pick<typeof PathModule, 'join' | 'sep'>;
  PROJECTS_DIR: string;
  DEFAULT_HARNESS: string;
  harnessEnabled(id: string): boolean;
  claudeHarness: { listTranscripts(dir: string): string[] };
  hasPendingLaunches(): boolean;
  resolvePendingLaunches(candidates: string[]): unknown;
  detectSessionTransitions(folder: string): unknown;
  refreshFolder(folder: string): unknown;
  notifyRendererProjectsChanged(scope: string): void;
  setProjectsWatcher(watcher: Watcher): void;
  setTimeout(fn: () => void, ms: number): unknown;
  clearTimeout(timer: unknown): void;
  console: Pick<Console, 'error'>;
}

export function createProjectsWatcher(get: () => ProjectsWatcherDeps) {
  function startProjectsWatcher(): void {
    const { fs, PROJECTS_DIR, harnessEnabled, DEFAULT_HARNESS, setProjectsWatcher, console } = get();
    if (!fs.existsSync(PROJECTS_DIR)) return;
    if (!harnessEnabled(DEFAULT_HARNESS)) return;

    const pendingFolders = new Set<string>();
    let debounceTimer: unknown = null;

    function flushChanges() {
      const { hasPendingLaunches, claudeHarness, path, PROJECTS_DIR, resolvePendingLaunches, fs, detectSessionTransitions, refreshFolder, notifyRendererProjectsChanged } = get();
      debounceTimer = null;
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
          try { candidates.push(...claudeHarness.listTranscripts(path.join(PROJECTS_DIR, folder))); } catch {}
        }
        resolvePendingLaunches(candidates);
      }

      let changed = false;
      for (const folder of folders) {
        const folderPath = path.join(PROJECTS_DIR, folder);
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

    try {
      const projectsWatcher = fs.watch(PROJECTS_DIR, { recursive: true }, (_eventType, filename) => {
        const { path, setTimeout, clearTimeout } = get();
        if (!filename) return;

        // filename is relative, e.g. "folder-name/sessions-index.json" or "folder-name/abc.jsonl"
        const parts = filename.split(path.sep);
        const folder = parts[0];
        if (!folder || folder === '.git') return;

        // Only care about .jsonl changes or top-level folder add/remove
        const basename = parts[parts.length - 1];
        if (parts.length === 1) {
          pendingFolders.add(folder);
        } else if (basename.endsWith('.jsonl')) {
          pendingFolders.add(folder);
        } else {
          return;
        }

        if (debounceTimer) clearTimeout(debounceTimer);
        debounceTimer = setTimeout(flushChanges, 500);
      });
      setProjectsWatcher(projectsWatcher);

      projectsWatcher.on('error', (err) => {
        console.error('Projects watcher error:', err);
      });
    } catch (err) {
      console.error('Failed to start projects watcher:', err);
    }
  }

  return { startProjectsWatcher };
}
