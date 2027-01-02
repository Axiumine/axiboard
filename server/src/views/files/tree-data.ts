// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The listings a tree of files needs, and what its rows say.
import { byteSize, foldersToList, type TreeRow } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import type { Link } from '../../link/link';
import type { ListRow } from '../../ui/list';
import { act } from '../../ui/act';

export type Listings = Record<string, FileEntry[] | undefined>;

export async function listFolder(link: Link, root: string, folder: string): Promise<FileEntry[]> {
  const listing = await act(link, 'list-project-directory', root, folder);
  return listing.entries ?? [];
}

/** The root and every open folder, each read by `list`. A folder that is gone shows as empty; a root that cannot be read says why. */
export async function listTree(link: Link, root: string, expanded: ReadonlySet<string>, list = listFolder): Promise<Listings> {
  const folders = foldersToList(expanded);
  const read = folders.map(async (folder) => {
    const entries = await list(link, root, folder).catch((error: unknown) => {
      if (folder === '') throw error;
      return [];
    });
    return [folder, entries] as const;
  });
  return Object.fromEntries(await Promise.all(read));
}

const folderMark = (open: boolean): string => (open ? '▾' : '▸');

export function treeRow({ entry, depth }: TreeRow, state: { expanded: ReadonlySet<string>; marked: ReadonlySet<string> }): ListRow {
  const isFolder = entry.type === 'directory';
  const ticked = state.marked.has(entry.relativePath);
  return {
    title: `${entry.name}${isFolder ? '/' : ''}`,
    detail: entry.type === 'file' ? byteSize(entry.size) : undefined,
    mark: `${ticked ? '✓' : ' '}${isFolder ? folderMark(state.expanded.has(entry.relativePath)) : ' '}`,
    tone: ticked ? 'accent' : undefined,
    indent: depth * 2,
  };
}
