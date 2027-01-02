// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Go to File for a paired device: the files of its project's folders that answer what is typed, as the computer's own box
// finds them (quick-open.ts, shared/src/quick-open-match.ts). The matching is done here: the names of a large project are
// megabytes, and a device asks again at each letter.

import { matchFiles } from '../../shared/src/quick-open-match';
import type { FoundFiles } from '../../shared/src/remote/dto-files';
import { listFileNames, type FolderFiles } from './quick-open';
import { allow } from './remote-api';
import { arrayOf, isInt, isPath, isText, optional } from './remote-checks';

const MOST_SHOWN = 200;
const USUALLY_SHOWN = 50;
/** How long the names read for a letter serve the next ones. A file made meanwhile is found a moment later. */
const KEPT_MS = 10_000;

allow('find-project-files', [arrayOf(isPath, 100), isText(500), optional(isInt(1, MOST_SHOWN))], { local: true });

interface QuickOpenDeps {
  /** The folders whose files a device reads. */
  roots: () => string[];
  names?: (folders: string[]) => Promise<FolderFiles[]>;
  now?: () => number;
}

/** The local method for createRemoteApi. */
export function createRemoteQuickOpen({ roots, names = listFileNames, now = Date.now }: QuickOpenDeps) {
  let kept: { of: string; at: number; files: Promise<FolderFiles[]> } | null = null;

  function namesOf(folders: string[]): Promise<FolderFiles[]> {
    const of = JSON.stringify(folders);
    if (kept?.of !== of || now() - kept.at > KEPT_MS) kept = { of, at: now(), files: names(folders) };
    return kept.files;
  }

  return {
    'find-project-files': async (_client: unknown, folders: string[], query: string, limit?: number | null): Promise<FoundFiles> => {
      const known = new Set(roots());
      const read = await namesOf(folders.filter((folder) => known.has(folder)));
      const files = read.flatMap(({ folder, files: inFolder }) => inFolder.map((rel) => ({ folder, rel })));
      return { files: matchFiles(files, query, limit ?? USUALLY_SHOWN), total: files.length };
    },
  };
}
