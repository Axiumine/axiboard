// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's changed files, from the REST answer's lines.

import type { PullRequestFile } from './pull-requests-types';

const MAX_PATCH_BYTES = 4 * 1024 * 1024; // all the patches of one pull request together
const MAX_FILES = 3000; // what GitHub itself lists at most

const FILE_STATUS: Record<string, string> = { added: 'added', removed: 'deleted', modified: 'modified', renamed: 'renamed', copied: 'added', changed: 'modified', unchanged: 'modified' };

interface Entry {
  filename: string;
  previous_filename?: unknown;
  status?: unknown;
  additions?: number;
  deletions?: number;
  patch?: unknown;
}

/** What a line holds, before it is known to be a file's. */
type Line = (Omit<Entry, 'filename'> & { filename?: unknown }) | null;

const isEntry = (entry: Line): entry is Entry => typeof entry?.filename === 'string';

/** The file of one line, or null when the line is not one. */
function entryOf(line: string): Entry | null {
  let entry: Line;
  try {
    entry = JSON.parse(line) as Line;
  } catch {
    return null;
  }
  return isEntry(entry) ? entry : null;
}

/** The patch of a file, unless the patches so far (`read`) take too much together. */
function patchOf(entry: Entry, read: { bytes: number }): { patch: string | null; tooLarge: boolean } {
  const patch = typeof entry.patch === 'string' ? entry.patch : null;
  if (patch === null) return { patch, tooLarge: false };
  read.bytes += Buffer.byteLength(patch);
  return read.bytes > MAX_PATCH_BYTES ? { patch: null, tooLarge: true } : { patch, tooLarge: false };
}

function fileOf(entry: Entry, read: { bytes: number }): PullRequestFile {
  return {
    path: entry.filename,
    oldPath: typeof entry.previous_filename === 'string' ? entry.previous_filename : null,
    status: FILE_STATUS[String(entry.status)] || 'modified',
    insertions: entry.additions || 0,
    deletions: entry.deletions || 0,
    ...patchOf(entry, read),
  };
}

/**
 * The files of a REST answer, one JSON object per line ({filename,
 * previous_filename, status, additions, deletions, patch}), in History's shape.
 * The patches stop at MAX_PATCH_BYTES all together, the files at MAX_FILES.
 */
export function parseFileLines(stdout: unknown): { files: PullRequestFile[]; truncated: boolean } {
  const given: unknown = stdout || '';
  const lines = String(given)
    .split('\n')
    .filter((line) => line.trim());
  const list: PullRequestFile[] = [];
  const read = { bytes: 0 };
  for (const line of lines) {
    if (list.length >= MAX_FILES) return { files: list, truncated: true };
    const entry = entryOf(line);
    if (entry) list.push(fileOf(entry, read));
  }
  return { files: list, truncated: false };
}
