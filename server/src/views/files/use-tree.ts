// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The state of one tree: what is open, ticked, selected, and the listings read for it.
import { resolve } from 'node:path';
import { useEffect, useState } from 'react';
import { createKept } from './kept';
import { foldersToList, parentRelative, treeRows, type TreeRow } from '@axiboard/shared/files-tree';
import type { FileEntry } from '@axiboard/shared/remote/dto-files';
import { collectFolders } from '@axiboard/shared/file-selection';
import { useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { listFolder, listTree, type Listings } from './tree-data';
import { useWatchedFolders } from './use-watch';

export interface Tree {
  readonly root: string;
  readonly listing: Loaded<Listings>;
  readonly rows: readonly TreeRow[];
  readonly expanded: ReadonlySet<string>;
  readonly marked: ReadonlySet<string>;
  readonly selected: string | null;
  /** The entry the cursor is on. */
  readonly current: FileEntry | null;
  /** What a command works on: the ticked entries, or the current one. */
  readonly chosen: readonly FileEntry[];
  readonly select: (rel: string) => void;
  readonly open: (rel: string, open: boolean) => void;
  readonly mark: (next: ReadonlySet<string>) => void;
  /** Every folder, level by level, without node_modules or .git, up to a limit; and none. */
  readonly expandAll: () => Promise<void>;
  readonly collapseAll: () => void;
  /** After a change: nothing stays ticked, and the folders are read again. */
  readonly changed: () => void;
}

const toSet = (from: ReadonlySet<string>, item: string, there: boolean): ReadonlySet<string> => {
  const next = new Set(from);
  if (there) next.add(item);
  else next.delete(item);
  return next;
};

/** The folders above a path, so that the tree shows it. */
function above(rel: string): string[] {
  const out: string[] = [];
  for (let folder = parentRelative(rel); folder; folder = parentRelative(folder)) out.push(folder);
  return out;
}

const useKeptFolders = createKept<ReadonlySet<string>>();
const useKeptRow = createKept<string | null>();

export function useTree(root: string, focused: boolean, reveal: string | undefined): Tree {
  const { link } = useShell();
  const key = [root, reveal].join('\n');
  const [expanded, setExpanded] = useKeptFolders(key, () => new Set(reveal ? above(reveal) : []));
  const [marked, mark] = useState<ReadonlySet<string>>(new Set());
  const [selected, keep] = useKeptRow(key, () => reveal ?? null);
  const select = (rel: string): void => keep(() => rel);
  const listing = useLoaded(root, (link) => listTree(link, root, expanded));
  const { reload } = listing;
  // Files change under the tree while the user is elsewhere: read them again when the keyboard comes back.
  useEffect(() => {
    if (focused) reload();
  }, [expanded, focused, reload]);
  // And while it is looked at: a folder or a file made outside shows without leaving it.
  useWatchedFolders(
    foldersToList(expanded).map((folder) => resolve(root, folder)),
    reload,
  );
  const rows = treeRows(listing.data ?? {}, expanded);
  const current = (rows.find((row) => row.entry.relativePath === selected) ?? rows[0])?.entry ?? null;
  const ticked = rows.filter((row) => marked.has(row.entry.relativePath)).map((row) => row.entry);
  const underCursor = current ? [current] : [];
  return {
    root,
    listing,
    rows,
    expanded,
    marked,
    selected,
    current,
    chosen: ticked.length ? ticked : underCursor,
    select,
    open: (rel, open) => setExpanded((was) => toSet(was, rel, open)),
    mark,
    expandAll: async () => {
      const folders = await collectFolders((rel) => listFolder(link, root, rel));
      setExpanded(() => new Set(folders));
    },
    collapseAll: () => setExpanded(() => new Set()),
    changed: () => {
      mark(new Set());
      reload();
    },
  };
}
