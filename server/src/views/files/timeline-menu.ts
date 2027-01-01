// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a commit of the Timeline offers, with the desktop's words and in its order.
import type { ProjectFolder } from '@axiboard/shared/remote/dto';
import type { TimelineEntry } from '@axiboard/shared/remote/dto-git';
import type { KeyBinding } from '../../ui/contract';
import type { TimelineRow } from './timeline-data';

export interface RowActions {
  readonly isFolder: boolean;
  /** The attached folder that is the repository: its History can show the commit. */
  readonly repository: ProjectFolder | undefined;
  readonly changes: () => void;
  readonly version: (entry: TimelineEntry) => void;
  readonly history: (entry: TimelineEntry) => void;
  readonly copy: (text: string) => void;
}

interface Item {
  readonly id: string;
  readonly title: string;
  readonly key: string;
  readonly detail?: string;
  readonly disabled?: boolean;
  readonly run: () => void;
}

const trimmed = (path: string): string => path.replace(/(?<![\\/])[\\/]+$/, '');

export const repositoryOf = (folders: readonly ProjectFolder[], repoRoot: string | null): ProjectFolder | undefined => folders.find((folder) => trimmed(folder.path) === trimmed(String(repoRoot)));

/** The menu of a row: what the uncommitted changes have, and what a commit has besides. */
export function timelineItems(row: TimelineRow, actions: RowActions): Item[] {
  const { isFolder, repository } = actions;
  const { entry } = row;
  const open: Item[] = isFolder ? [] : [{ id: 'changes', title: 'Open Changes', key: 'return', run: actions.changes }];
  if (!entry) return open;
  const version: Item[] = isFolder ? [] : [{ id: 'version', title: 'Open File at This Version', key: 'v', run: () => actions.version(entry) }];
  const detached: Pick<Item, 'detail' | 'disabled'> = repository ? {} : { detail: 'attach the repository', disabled: true };
  return [
    ...open,
    ...version,
    { id: 'history', title: 'Show in History', key: 'h', run: () => actions.history(entry), ...detached },
    { id: 'copy-id', title: 'Copy Commit ID', key: 'y', run: () => actions.copy(entry.hash) },
    { id: 'copy-message', title: 'Copy Commit Message', key: 'shift+y', run: () => actions.copy(entry.subject) },
  ];
}

const LABELS: ReadonlyMap<string, string> = new Map([
  ['v', 'version'],
  ['h', 'history'],
  ['y', 'copy commit id'],
]);

/** The same as keys; Enter is the list's own. */
export const timelineBindings = (items: readonly Item[]): KeyBinding[] =>
  items
    .filter((item) => item.key !== 'return' && !item.disabled)
    .map((item) => {
      const label = LABELS.get(item.key);
      return { key: item.key, ...(label === undefined ? {} : { label }), run: item.run };
    });
