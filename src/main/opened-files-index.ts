// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The text of the opened files in the search index, as get-memories does for
// agent files: read off the main thread, one file at a time, and written in one
// step once all are read. A change to the list while it is read starts it again
// with the list as it is then, so the index never goes back to an older one.

import fs from 'fs';
import path from 'path';
import { fileLookup, type FileLookup } from './file-lookup';
import { isViewableFileAsync, previewType } from './project-files';
import type { OpenedFilesState } from './opened-files';

/** A file to read has longer than one to stat: up to 2 MB off a slow drive. */
const READ_TIMEOUT_MS = 30000;

/** A search entry of an opened file: `folder` is none, which the database takes an empty one for. */
interface IndexedFile {
  id: string;
  type: string;
  folder: string;
  title: string;
  body: string;
}
interface OpenedIndexDeps {
  deleteSearchType: (type: string) => void;
  upsertSearchEntries: (entries: IndexedFile[]) => void;
  lookup?: FileLookup;
}

/** The search entry of one opened file, or null when it has no text to search or cannot be read. */
async function entryOf(filePath: string, lookup: FileLookup): Promise<IndexedFile | null> {
  if (!['text', 'html'].includes(previewType(filePath))) return null;
  try {
    const stat = await lookup.stat(filePath);
    const body = await lookup.run(filePath, async () => ((await isViewableFileAsync(filePath, stat)) ? fs.promises.readFile(filePath, 'utf8') : null), { timeoutMs: READ_TIMEOUT_MS });
    if (body === null) return null;
    return { id: filePath, type: 'opened', folder: '', title: `${path.basename(filePath)} ${path.dirname(filePath)}`, body };
  } catch {
    return null;
  }
}

/** Puts the opened files of `state` in the search index; resolves once the index is of the last state given. */
function createOpenedIndex({ deleteSearchType, upsertSearchEntries, lookup = fileLookup }: OpenedIndexDeps) {
  let next: OpenedFilesState | null = null;
  let running: Promise<void> | null = null;
  const newer = (): boolean => next !== null;

  async function run(): Promise<void> {
    while (next) {
      const state = next;
      next = null;
      const entries: IndexedFile[] = [];
      for (const { filePath } of state.opened) {
        const entry = await entryOf(filePath, lookup);
        if (entry) entries.push(entry);
      }
      if (newer()) continue;
      try {
        deleteSearchType('opened');
        upsertSearchEntries(entries);
      } catch {
        /* the index stays as it was */
      }
    }
    running = null;
  }

  return function index(state: OpenedFilesState): Promise<void> {
    next = state;
    // Started a moment later: a run with nothing to wait for would be over before it is kept here, and be kept for good.
    running ??= Promise.resolve().then(run);
    return running;
  };
}

export { createOpenedIndex, READ_TIMEOUT_MS };
export type { IndexedFile };
