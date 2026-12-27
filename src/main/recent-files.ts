// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files that came last in a project's folder, for the widget of its Overview and list-recent-project-files. The folder is
// walked off the main thread, a level at a time, so that the files near the top are found however many there are below.
// Left out: what starts with a dot, the repositories in the project's own folder and the dependencies, and at the top the
// brief and local.sh, which every project has.
import fs from 'node:fs';
import path from 'node:path';
import { ENV_FILE_NAME } from '../../shared/src/env-files-model';
import { BRIEF_FILES } from './brief-save';
import { mapLimit } from './disk-usage';
import { ENV_SKIP_DIRS } from './env-files';
import { ADDED_FILES_DIR, REPOS_DIR } from './project-layout';

const NOT_LISTED: ReadonlySet<string> = new Set([...BRIEF_FILES, ENV_FILE_NAME]);
/** Levels under the project's folder. */
const MOST_LEVELS = 6;
/** Files and folders looked at: with more, the ones left out are the deepest. */
const MOST_ENTRIES = 10_000;
/** Folders read, or files looked at, together. */
const AT_ONCE = 16;

/** `relativePath` is from the folder walked. */
export interface RecentFile {
  name: string;
  relativePath: string;
  size: number;
  addedMs: number;
}
export interface RecentFiles {
  files: RecentFile[];
  isPart: boolean;
}

type Entry = fs.Dirent & { at: string };

const entriesOf = async (root: string, dir: string): Promise<Entry[]> => {
  // A folder that cannot be opened hides what is in it, and nothing else.
  const entries = await fs.promises.readdir(path.join(root, dir), { withFileTypes: true }).catch(() => []);
  return entries.filter(({ name }) => !name.startsWith('.')).map((entry) => Object.assign(entry, { at: path.join(dir, entry.name) }));
};

const isWalked = ({ name, at }: Entry): boolean => at !== REPOS_DIR && !ENV_SKIP_DIRS.has(name);

/**
 * When a file came: when it was made or, where the disk does not say, when it changed last. A copy can keep the time the
 * first one was made, so one of the added files came when it was written.
 */
function cameAt({ birthtimeMs, mtimeMs }: fs.Stats, relativePath: string): number {
  return birthtimeMs > 0 && !relativePath.startsWith(ADDED_FILES_DIR + path.sep) ? birthtimeMs : mtimeMs;
}

async function fileAt(root: string, { name, at }: Entry): Promise<RecentFile | null> {
  try {
    const stat = await fs.promises.lstat(path.join(root, at));
    return { name, relativePath: at, size: stat.size, addedMs: cameAt(stat, at) };
  } catch {
    // It went while the folder was walked.
    return null;
  }
}

/** The latest `most` files of `root`, latest first. `isPart`: not all of them were looked at. */
export async function recentFilesIn(root: string, most: number): Promise<RecentFiles> {
  const found: RecentFile[] = [];
  let left = MOST_ENTRIES;
  let level = [''];
  for (let depth = 0; level.length && left > 0 && depth <= MOST_LEVELS; depth += 1) {
    const entries = (await mapLimit(level, AT_ONCE, (dir) => entriesOf(root, dir))).flat();
    const looked = entries.slice(0, left);
    left -= entries.length;
    const files = looked.filter((entry) => entry.isFile() && !NOT_LISTED.has(entry.at));
    found.push(...(await mapLimit(files, AT_ONCE, (entry) => fileAt(root, entry))).filter((file) => file !== null));
    level = looked.filter((entry) => entry.isDirectory() && isWalked(entry)).map(({ at }) => at);
  }
  found.sort((a, b) => b.addedMs - a.addedMs || a.relativePath.localeCompare(b.relativePath));
  // The folders of the next level, when what was looked at ends just before them, were not.
  return { files: found.slice(0, most), isPart: left < 0 || (left === 0 && level.length > 0) };
}
