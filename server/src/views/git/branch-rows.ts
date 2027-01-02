// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The files of all that a branch has more than its main branch, as a list or a tree of folders: one list, as nothing of
// it is staged or not.
import { treeRows } from '@axiboard/shared/git-tree';
import type { BranchChanges } from '../../../../src/common/ipc/branch-diff-api';
import type { ListRow } from '../../ui/list';
import { nameText } from '../../ui/plain-text';
import { toneOfLetter } from './changes-rows';

export type BranchChange = BranchChanges['changes'][number];

export type BranchRow =
  { readonly kind: 'folder'; readonly key: string; readonly path: string; readonly name: string; readonly depth: number; readonly count: number; readonly collapsed: boolean } | { readonly kind: 'file'; readonly key: string; readonly change: BranchChange; readonly name: string; readonly depth: number };

const fileRow = (change: BranchChange, name: string, depth: number): BranchRow => ({ kind: 'file', key: change.path, change, name, depth });

export function branchRows(changes: readonly BranchChange[], { tree, collapsed }: { tree: boolean; collapsed: ReadonlySet<string> }): BranchRow[] {
  if (!tree) return changes.map((change) => fileRow(change, change.path, 0));
  return treeRows(changes, { collapsed, compact: true }).map((row): BranchRow => {
    if (row.kind === 'file') return fileRow(row.item, row.name, row.depth);
    return { kind: 'folder', key: `${row.key}/`, path: row.key, name: row.name, depth: row.depth, count: row.count, collapsed: row.collapsed };
  });
}

/** One that git does not follow yet is untracked, as in what is not committed. */
const letterOf = ({ worktreeStatus = '?' }: BranchChange): string => (worktreeStatus === '?' ? 'U' : worktreeStatus.charAt(0));

export function branchRowOf(row: BranchRow): ListRow {
  if (row.kind === 'folder') return { title: `${nameText(row.name)}/`, detail: String(row.count), mark: row.collapsed ? '▸' : '▾', tone: 'muted', indent: row.depth * 2 };
  const letter = letterOf(row.change);
  return { title: nameText(row.name), mark: letter, tone: toneOfLetter(letter), indent: row.depth * 2 };
}
