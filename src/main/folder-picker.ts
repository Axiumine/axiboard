// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the system's folder picker starts when a folder is added to a project:
// the parent of the folder added last, so the folders beside it are one click
// away. Linux does not remember a place by itself and opens on "Recent".

import fs from 'node:fs';
import path from 'node:path';

// The folder added last, in any project: the settings key it is kept under.
export const LAST_ADDED_FOLDER_KEY = 'lastAddedFolder';

/**
 * The parent of the first of `folders` that has one on disk, or undefined to
 * leave the choice to the system. Values that are not absolute paths are skipped.
 */
export function pickerStartFolder(folders: readonly unknown[]): string | undefined {
  for (const folder of folders) {
    if (typeof folder !== 'string' || !path.isAbsolute(folder)) continue;
    const parent = path.dirname(path.resolve(folder));
    try {
      if (fs.statSync(parent).isDirectory()) return parent;
    } catch {
      // Not on disk any more: the next folder is tried.
    }
  }
  return undefined;
}
