// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files Go to File (⌘P, Ctrl+P in a project's Files tab) offers: the names of all the
// project's folders, read each time it opens. The ones Git ignores are among them, as a
// .env is looked for too, but not what tools download or build. The window does the matching.

import path from 'node:path';
import { readFolderFiles } from './file-name-search';

export interface FolderFiles {
  folder: string;
  /** Relative to the folder, with '/'. */
  files: string[];
}

export function listFileNames(folders: unknown): Promise<FolderFiles[]> {
  const asked: unknown[] = Array.isArray(folders) ? folders : [];
  const usable = asked.filter((folder): folder is string => typeof folder === 'string' && path.isAbsolute(folder));
  return Promise.all(usable.map(async (folder) => ({ folder, files: await readFolderFiles(folder, { ignored: true }) })));
}
