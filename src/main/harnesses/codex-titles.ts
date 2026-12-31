// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The thread names of codex's title index (session_index.jsonl), kept while the file does not change.

import { readFileSync, statSync, type Stats } from 'node:fs';
import { fieldsIn, isObject } from '../../common/unknown-values';

/** The stat of the title index, and the titles read at that stat. */
interface TitleIndexCache {
  filePath: string;
  mtimeMs: number;
  ctimeMs: number;
  ino: number;
  size: number;
  titles: Map<string, string | null>;
}

let cachedTitleIndex: TitleIndexCache | null = null;

/** Whether the file is the one that was read, and as it was then. */
function unchanged(cached: TitleIndexCache, filePath: string, stat: Stats): boolean {
  return cached.filePath === filePath && cached.mtimeMs === stat.mtimeMs && cached.ctimeMs === stat.ctimeMs && cached.ino === stat.ino && cached.size === stat.size;
}

/** The thread and the title a line of the index gives it; undefined when the line names none. */
function titleOf(line: string): [string, string | null] | undefined {
  if (!line.trim()) return undefined;
  let entry: unknown;
  try {
    entry = JSON.parse(line);
  } catch {
    return undefined;
  }
  const { id, thread_name: name } = fieldsIn(entry);
  if (typeof id !== 'string' || typeof name !== 'string') return undefined;
  // Keep an empty newest record too: it means the title was cleared and must
  // supersede any older non-empty entry for the same id.
  return [id, name.trim() || null];
}

function titlesOf(body: string): Map<string, string | null> {
  const titles = new Map<string, string | null>();
  for (const line of body.split('\n')) {
    const titled = titleOf(line);
    if (titled) titles.set(...titled);
  }
  return titles;
}

/** The titles of the index at `filePath`, the newest record of an id winning; null when it cannot be read. */
function titlesAt(filePath: string): Map<string, string | null> | null {
  let stat: Stats;
  try {
    stat = statSync(filePath);
  } catch (err) {
    // A missing index is a valid empty state (for example before Codex has
    // named its first thread). Other read errors must not erase cached titles.
    if (isObject(err) && err.code === 'ENOENT') return new Map();
    return null;
  }

  if (cachedTitleIndex && unchanged(cachedTitleIndex, filePath, stat)) return cachedTitleIndex.titles;

  let body: string;
  try {
    body = readFileSync(filePath, 'utf8');
  } catch {
    return null;
  }

  const titles = titlesOf(body);
  cachedTitleIndex = { filePath, mtimeMs: stat.mtimeMs, ctimeMs: stat.ctimeMs, ino: stat.ino, size: stat.size, titles };
  return titles;
}

export { titlesAt };
