// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-untracked-stats.ts — the lines the untracked files of a checkout add,
// for the numbers of the Git tab and of the History's Uncommitted Changes.
//
// `git diff` does not see an untracked file, so its lines are counted here. A
// checkout can hold a huge untracked tree (a build folder that is not ignored
// yet), so the files are read a few at a time and off the main thread, and
// only while there is little to read: with more than MAX_FILES files, or more
// than MAX_TOTAL_BYTES of them, no count is given at all, and the views show
// no number, as they do for a binary file.

import fs from 'fs';
import path from 'path';
import { mapLimit } from './disk-usage';

/** A file over this is not counted. */
const MAX_FILE_BYTES = 2 * 1024 * 1024;
/** More untracked files than this and none is counted. */
const MAX_FILES = 1000;
/** More bytes than this to read in all and none is counted. */
const MAX_TOTAL_BYTES = 16 * 1024 * 1024;
/** How many files are read at the same time. */
const AT_ONCE = 4;

/** The size of a file of `dir` that may be counted, or null for what may not (outside `dir`, not a file, too big, gone). */
async function countableSize(dir: string, relative: string): Promise<number | null> {
  const absolute = path.resolve(dir, relative);
  const inside = path.relative(dir, absolute);
  if (inside.startsWith('..' + path.sep) || path.isAbsolute(inside)) return null;
  try {
    const stat = await fs.promises.stat(absolute);
    return stat.isFile() && stat.size <= MAX_FILE_BYTES ? stat.size : null;
  } catch {
    return null;
  }
}

/** The lines of a text file, the last one counted when it has no newline; null for a file with a NUL byte in it (binary). */
function linesOf(bytes: Buffer): number | null {
  if (bytes.includes(0)) return null;
  if (!bytes.length) return 0;
  return bytes.toString('utf8').split('\n').length - (bytes.at(-1) === 10 ? 1 : 0);
}

/**
 * The lines of each untracked file in `relatives` (paths from `dir`), for the
 * text files within the limits. A file with no entry has no count; so has
 * every file when there are too many to read.
 */
export async function untrackedLineCounts(dir: string, relatives: readonly string[]): Promise<Map<string, number>> {
  const counts = new Map<string, number>();
  if (relatives.length > MAX_FILES) return counts;
  const sizes = await mapLimit(relatives, AT_ONCE, (relative) => countableSize(dir, relative));
  const total = sizes.reduce<number>((sum, size) => sum + (size ?? 0), 0);
  if (total > MAX_TOTAL_BYTES) return counts;
  await mapLimit(relatives, AT_ONCE, async (relative, index) => {
    if (sizes[index] == null) return;
    try {
      const lines = linesOf(await fs.promises.readFile(path.resolve(dir, relative)));
      if (lines !== null) counts.set(relative, lines);
    } catch {
      /* gone since it was measured: no count */
    }
  });
  return counts;
}
