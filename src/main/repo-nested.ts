// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-nested.ts — the repositories inside a folder that is not one.

import fs from 'fs';
import path from 'path';

const SCAN_DEPTH = 3;
const SCAN_MAX_DIRS = 3000;
const SCAN_MAX_REPOS = 40;
const SCAN_SKIP = new Set(['node_modules', 'dist', 'build', 'out', 'vendor', 'target', 'venv', '__pycache__']);
// Hidden folders are skipped, except the ones worktrees live in.
const SCAN_HIDDEN = new Set(['.claude', '.codex', '.repos', '.worktrees']);

/** A .git entry: a folder for a clone, a file for a worktree. */
function hasGitEntry(dir: string): boolean {
  try {
    fs.lstatSync(path.join(dir, '.git'));
    return true;
  } catch {
    return false;
  }
}

/** The folders of `dir` the scan goes into. A symlink's dirent is not a directory, so links are never followed. */
function scannedFolders(dir: string): string[] {
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(dir, { withFileTypes: true });
  } catch {
    return [];
  }
  return entries
    .filter((entry) => entry.isDirectory() && !SCAN_SKIP.has(entry.name) && (!entry.name.startsWith('.') || SCAN_HIDDEN.has(entry.name)))
    .map((entry) => entry.name)
    .sort((a, b) => a.localeCompare(b))
    .map((name) => path.join(dir, name));
}

/**
 * Every directory under `root` that `isRepo` takes for a repository (by default a .git entry), at most
 * SCAN_DEPTH levels down. A repository found is not searched further: its own worktrees come from git.
 */
function findNestedRepos(root: string, isRepo: (dir: string) => boolean = hasGitEntry): string[] {
  const found: string[] = [];
  const queue: { dir: string; depth: number }[] = [{ dir: root, depth: 0 }];
  let visited = 0;
  for (let next = queue.shift(); next && visited < SCAN_MAX_DIRS && found.length < SCAN_MAX_REPOS; next = queue.shift()) {
    const { dir, depth } = next;
    visited += 1;
    if (depth > 0 && isRepo(dir)) {
      found.push(dir);
      continue;
    }
    if (depth >= SCAN_DEPTH) continue;
    queue.push(...scannedFolders(dir).map((folder) => ({ dir: folder, depth: depth + 1 })));
  }
  return found;
}

export { findNestedRepos, hasGitEntry };
