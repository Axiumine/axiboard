// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import fs from 'fs';
import path from 'path';

// A .env is a few lines; anything larger under that name is something else.
const ENV_FILE_MAX_BYTES = 1024 * 1024;
/** Folders no walk of a project goes into: Git's own, and the dependencies. */
export const ENV_SKIP_DIRS = new Set(['.git', '.hg', 'node_modules', 'vendor', '.venv', 'venv']);
// A .env sits near the top of a repository or of one of its packages. The walk
// runs on the main thread, so it ends after this many levels and folders.
const ENV_WALK_MAX_DEPTH = 6;
const ENV_WALK_MAX_FOLDERS = 2000;

/** A folder to read, by its path from the folder walked and how deep it is. */
interface Level {
  relativeDir: string;
  depth: number;
}

const isDirectory = (dir: string): boolean => {
  try {
    return fs.statSync(dir).isDirectory();
  } catch {
    return false;
  }
};
const isEnvName = (name: string): boolean => name === '.env' || name.startsWith('.env.');
const isSkipped = (name: string): boolean => name.startsWith('.') || ENV_SKIP_DIRS.has(name);
const isSmall = (file: string): boolean => {
  try {
    return fs.statSync(file).size <= ENV_FILE_MAX_BYTES;
  } catch {
    return false;
  }
};

/** What one folder holds: its .env files (paths from the folder walked) and the folders to read next. */
function readFolder(root: string, { relativeDir, depth }: Level): { files: string[]; folders: Level[] } {
  const found = { files: [] as string[], folders: [] as Level[] };
  let entries: fs.Dirent[];
  try {
    entries = fs.readdirSync(path.join(root, relativeDir), { withFileTypes: true });
  } catch {
    return found;
  }
  for (const entry of entries) {
    const relativePath = path.join(relativeDir, entry.name);
    if (entry.isDirectory()) {
      if (depth < ENV_WALK_MAX_DEPTH && !isSkipped(entry.name)) found.folders.push({ relativeDir: relativePath, depth: depth + 1 });
      // Not a link: a symlink is neither, so one to a folder outside the repository is never followed.
    } else if (entry.isFile() && isEnvName(entry.name) && isSmall(path.join(root, relativePath))) {
      found.files.push(relativePath);
    }
  }
  return found;
}

/**
 * The .env files recursively within a folder: `.env` and `.env.*`, sorted, files
 * only, as relative paths. Hidden directories, dependency folders and symlinks are skipped.
 * Big files are left out — a .env is a few lines, and anything large
 * under that name is something else. The walk goes level by level, so the
 * folders near the top are read first, and it ends at ENV_WALK_MAX_DEPTH
 * levels or ENV_WALK_MAX_FOLDERS folders.
 */
export function listEnvFiles(dir: unknown): string[] {
  const root = typeof dir === 'string' ? path.resolve(dir.trim()) : '';
  if (!root || !isDirectory(root)) return [];
  const names: string[] = [];
  const levels: Level[] = [{ relativeDir: '', depth: 0 }];
  // The array grows while it is walked: each folder read adds the folders below it, up to the limit.
  for (const level of levels) {
    const found = readFolder(root, level);
    names.push(...found.files);
    levels.push(...found.folders.slice(0, Math.max(0, ENV_WALK_MAX_FOLDERS - levels.length)));
  }
  return names.sort((a, b) => Number(a > b) - Number(a < b));
}
