// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a long press on a record of the history copies.
import * as Clipboard from 'expo-clipboard';

import type { SheetOption } from '@/components/Sheet';
import { branchNameOf } from '@axiboard/shared/git-graph-branch-name';
import type { HistoryRow } from './history';

const copy = (text: string) => () => {
  Clipboard.setStringAsync(text).catch(() => {});
};

/**
 * `row` and `rows` carry git's own hashes, without what tells the repositories of the list apart; `rows` are those of
 * the record's repository, newest first. The working tree has nothing to copy, and a record whose branch is not known
 * offers none.
 */
export function copyOptions(row: HistoryRow, rows: readonly HistoryRow[], currentBranch?: string | null): SheetOption[] {
  if (row.kind === 'uncommitted') return [];
  const branch = branchNameOf(rows, row.hash, currentBranch);
  return [...(branch ? [{ label: 'Copy Branch Name', hint: branch, onPress: copy(branch) }] : []), { label: 'Copy commit hash', onPress: copy(row.hash) }, { label: 'Copy subject', onPress: copy(row.subject) }];
}
