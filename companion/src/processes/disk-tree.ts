// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is open under the Task Manager's disk ring, and the folders the computer
// listed for it (get-disk-folder-children). The store and its rows are shared
// with the desktop and Axiboard Server (@axiboard/shared/disk-tree).

import { useState, useSyncExternalStore } from 'react';

import { DiskTree, withoutFolders, type DiskView } from '@axiboard/shared/disk-tree';
import { request, useCapability } from '@/store/connection';

export { DiskTree, withoutFolders };

// A folder nobody measured yet can be a whole disk: the computer takes its time.
const LIST_TIMEOUT_MS = 10 * 60 * 1000;

/** The tree under the ring of the disk mounted at `mount`. */
export function useDiskTree(mount: string | null) {
  const lists = useCapability('get-disk-folder-children');
  const [tree] = useState(() => new DiskTree((dir, again, limit) => request('get-disk-folder-children', [dir, again, limit], { timeoutMs: LIST_TIMEOUT_MS })));
  const { open, dirs } = useSyncExternalStore(tree.subscribe, tree.getSnapshot);
  const root = lists ? mount : null;
  return {
    view: { open, dirs, mount: root } satisfies DiskView,
    lists,
    toggle: (id: string) => tree.toggle(id, root),
    refresh: () => tree.refresh(root),
  };
}

export type OpenDiskTree = ReturnType<typeof useDiskTree>;
