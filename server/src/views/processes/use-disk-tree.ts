// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is open under a disk, and the folders the computer listed for it (shared/src/disk-tree.ts).
import { useState, useSyncExternalStore } from 'react';
import { DiskTree, type DiskView } from '@axiboard/shared/disk-tree';
import { useShell } from '../../ui/hooks';
import { diskAsk } from './reads';

export interface OpenDiskTree {
  readonly view: DiskView;
  /** False for a computer too old to list a folder. */
  readonly lists: boolean;
  readonly toggle: (id: string) => void;
  /** Reads the open folders again. */
  readonly refresh: () => Promise<void>;
}

/** `mount` is where the disk of the ring is mounted: what "Other files" opens. */
export function useDiskTree(mount: string | null): OpenDiskTree {
  const { link } = useShell();
  const [tree] = useState(() => new DiskTree(diskAsk(link)));
  const { open, dirs } = useSyncExternalStore(tree.subscribe, tree.getSnapshot);
  const lists = link.has('get-disk-folder-children');
  const root = lists ? mount : null;
  return {
    view: { open, dirs, mount: root },
    lists,
    toggle: (id) => tree.toggle(id, root),
    refresh: () => tree.refresh(root),
  };
}
