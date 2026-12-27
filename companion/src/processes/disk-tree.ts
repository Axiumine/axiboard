// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is open under the Task Manager's disk ring, and the folders the computer
// listed for it (get-disk-folder-children). The rows themselves are shared with
// the desktop (@axiboard/shared/disk-tree).

import { useState, useSyncExternalStore } from 'react';

import { DiskDirs, dirOfRow, entriesShown, type DiskRow, type DiskView } from '@axiboard/shared/disk-tree';
import { request, useCapability } from '@/store/connection';

// A folder nobody measured yet can be a whole disk: the computer takes its time.
const LIST_TIMEOUT_MS = 10 * 60 * 1000;

type Snapshot = Pick<DiskView, 'open' | 'dirs'>;

export class DiskTree {
  private readonly dirs: DiskDirs;
  private readonly listeners = new Set<() => void>();
  private snapshot: Snapshot = { open: new Set(), dirs: new Map() };

  constructor(ask: ConstructorParameters<typeof DiskDirs>[0]) {
    this.dirs = new DiskDirs(ask, () => this.draw(this.snapshot.open));
  }

  subscribe = (listener: () => void): (() => void) => {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  };

  getSnapshot = (): Snapshot => this.snapshot;

  /** Opens or closes what a row opens, and reads the folder it needs. */
  toggle(id: string, mount: string | null): void {
    const open = new Set(this.snapshot.open);
    if (!open.delete(id)) {
      open.add(id);
      const dir = dirOfRow(id, mount);
      if (dir) void this.dirs.load(dir, entriesShown(open, dir));
    }
    this.draw(open);
  }

  /** After "Measure again": the open folders are read again, the others forgotten. */
  async refresh(mount: string | null): Promise<void> {
    const reading = this.dirs.refresh(this.snapshot.open, mount);
    this.draw(this.snapshot.open);
    await reading;
  }

  private draw(open: ReadonlySet<string>): void {
    this.snapshot = { open, dirs: this.dirs.snapshot() };
    for (const listener of this.listeners) listener();
  }
}

/** The rows with a computer too old to list a folder: what is in them is all there is. */
export const withoutFolders = (rows: DiskRow[]): DiskRow[] => rows.map((row) => (row.opens?.startsWith('dir:') ? { ...row, opens: null } : row));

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
