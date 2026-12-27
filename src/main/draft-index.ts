// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which files have a draft, and when each was written: what the Files tab
// lists, without reading the drafts' text each time. The folder is read once,
// off the main thread; from then on the store says what it keeps and drops
// (file-drafts.ts). Only the list comes from here: a draft's text is always
// read from its own file.

import fs from 'fs';
import path from 'path';
import { listsChanged, lookEach, missed, type FileLookup } from './file-lookup';
import { codeOf } from '../common/unknown-values';

interface Listed {
  filePath: string;
  updatedAt?: string;
}
interface DraftIndexDeps {
  dir: string;
  parse: (text: string) => Listed | null;
  lookup: FileLookup;
}
/** Whether a draft's file is there; `unreachable` when it does not answer. */
interface There {
  exists: boolean;
  unreachable?: true;
}

/** What the index holds: the date of each draft, by its file. */
interface Kept {
  dates: Map<string, string | undefined>;
  // Removed by this run: a read of the folder that was under way does not bring one back.
  gone: Set<string>;
}

/** One draft of the folder into the index; false when it could not be read and may be later. */
async function add(file: string, { dates, gone }: Kept, parse: DraftIndexDeps['parse']): Promise<boolean> {
  let text: string;
  try {
    text = await fs.promises.readFile(file, 'utf8');
  } catch (err) {
    return codeOf(err) === 'ENOENT';
  }
  const draft = parse(text);
  // What the store said meanwhile is newer than what was read.
  if (draft && !dates.has(draft.filePath) && !gone.has(draft.filePath)) dates.set(draft.filePath, draft.updatedAt);
  return true;
}

/** Every draft of the folder into the index; false when something in it could not be read. */
async function readFolder(dir: string, kept: Kept, parse: DraftIndexDeps['parse']): Promise<boolean> {
  let names: string[];
  try {
    names = await fs.promises.readdir(dir);
  } catch (err) {
    return codeOf(err) === 'ENOENT';
  }
  let complete = true;
  for (const name of names.filter((n) => n.endsWith('.json'))) complete = (await add(path.join(dir, name), kept, parse)) && complete;
  return complete;
}

function createDraftIndex({ dir, parse, lookup }: DraftIndexDeps) {
  const look = (filePath: string): Promise<There> =>
    lookup.stat(filePath).then(
      () => ({ exists: true }),
      (err: unknown) => ({ exists: false, ...missed(err, listsChanged) }),
    );
  const held: Kept = { dates: new Map(), gone: new Set() };
  const { dates, gone } = held;
  let reading: Promise<void> | null = null;

  /** The folder read once; again at the next list when something in it could not be read. */
  function load(): Promise<void> {
    reading ??= readFolder(dir, held, parse).then((complete) => {
      if (!complete) reading = null;
    });
    return reading;
  }

  return {
    kept(filePath: string, updatedAt: string | undefined): void {
      gone.delete(filePath);
      dates.set(filePath, updatedAt);
    },
    dropped(filePath: string): void {
      gone.add(filePath);
      dates.delete(filePath);
    },
    /** The drafts by path, each with whether its file is there. */
    list: async (): Promise<Array<{ filePath: string; updatedAt: string | undefined } & There>> => {
      await load();
      // Every draft of now was looked up; one dropped meanwhile was too, and is left out.
      return lookEach(
        () => [...dates.keys()],
        look,
        (there) =>
          [...there]
            .filter(([filePath]) => dates.has(filePath))
            .map(([filePath, found]) => ({ filePath, updatedAt: dates.get(filePath), ...found }))
            .sort((a, b) => a.filePath.localeCompare(b.filePath)),
      );
    },
  };
}

export { createDraftIndex };
