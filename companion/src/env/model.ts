// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Project } from '@/projects/model';
import { filesRoots, type FilesRoot } from '@/files/model';
import type { EnvFileEntry, EnvFilesState } from '@axiboard/shared/remote/dto-git';
export type { EnvFileEntry, EnvFilesState };

export type EnvRow = EnvFileEntry & { label: string };

/**
 * The tab's rows: the project folder, then each attached folder in the
 * project's order, with the Files tab's labels; only the folders the
 * computer listed.
 */
export function envRows(project: Pick<Project, 'root' | 'folders'>, entries: readonly EnvFileEntry[] | undefined): EnvRow[] {
  const known = new Map((entries || []).map((entry) => [entry.path, entry]));
  return filesRoots(project)
    .filter((root: FilesRoot) => known.has(root.path))
    .map((root: FilesRoot) => ({ ...(known.get(root.path) as EnvFileEntry), label: root.label }));
}

/** Whether a row warns that Git would commit its file. */
export function envNeedsIgnore(row: Pick<EnvFileEntry, 'exists' | 'gitIgnored'>): boolean {
  return row.exists && row.gitIgnored === false;
}
