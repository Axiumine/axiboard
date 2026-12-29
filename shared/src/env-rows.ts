// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of the Preload environment tab: what project-env-files answers, with the labels of the Files tab.

import { filesRoots, type ProjectPlaces } from './files-tree';
import type { EnvFileEntry } from './remote/dto-git';

type EnvRow = EnvFileEntry & { label: string };

/**
 * The tab's rows: the project folder, then each attached folder in the
 * project's order, with the Files tab's labels; only the folders the
 * computer listed.
 */
function envRows(project: ProjectPlaces, entries: readonly EnvFileEntry[] | undefined): EnvRow[] {
  const known = new Map((entries || []).map((entry) => [entry.path, entry]));
  return filesRoots(project).flatMap((root) => {
    const entry = known.get(root.path);
    return entry ? [{ ...entry, label: root.label }] : [];
  });
}

/** Whether a row warns that Git would commit its file. */
function envNeedsIgnore(row: Pick<EnvFileEntry, 'exists' | 'gitIgnored'>): boolean {
  return row.exists && row.gitIgnored === false;
}

export type { EnvRow };
export { envRows, envNeedsIgnore };
