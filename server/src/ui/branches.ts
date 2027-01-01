// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The branch each folder is on now, for the side bar and the session's header.
import type { Link } from '../link/link';
import { useEvery } from './every';
import { useLoaded } from './hooks';

/** The engine keeps the answer of a folder this long (projects-git-folders.ts). */
const BRANCH_MS = 30_000;
const MOST_FOLDERS = 30;

/** '' for a folder with no branch: not a repository, or one that cannot be read. */
async function branchOf(link: Link, folder: string): Promise<[string, string]> {
  const status = await link.request('get-folder-git-status', folder).catch(() => null);
  return [folder, status?.branch ?? ''];
}

/** By folder: only full paths are asked of the engine. */
export function useBranches(folders: readonly string[]): Readonly<Record<string, string>> {
  const asked = [...new Set(folders.filter((folder) => folder.startsWith('/')))].sort((a, b) => a.localeCompare(b)).slice(0, MOST_FOLDERS);
  const read = async (link: Link): Promise<Record<string, string>> => (link.has('get-folder-git-status') ? Object.fromEntries(await Promise.all(asked.map((folder) => branchOf(link, folder)))) : {});
  const loaded = useLoaded(`branches:${asked.join('\n')}`, read, ['process-exited']);
  useEvery(BRANCH_MS, loaded.reload);
  return loaded.data ?? {};
}
