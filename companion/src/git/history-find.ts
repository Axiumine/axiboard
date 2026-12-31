// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Find in the history and the choice of branches, over what the phone has loaded.
import type { RepoRow } from './multi-history';
import { badgeTexts } from './row-width';

/** The rows that say `query` in their subject, author, hash or refs, newest first. */
export function findRows(rows: readonly RepoRow[], query: string): string[] {
  const wanted = query.trim().toLowerCase();
  if (!wanted) return [];
  const said = (row: RepoRow) => [row.subject, row.authorName, row.shortHash, ...badgeTexts(row)].join('\n').toLowerCase();
  return rows.filter((row) => said(row).includes(wanted)).map((row) => row.hash);
}

/** The branches still chosen after one is ticked or unticked; every one of them again as 'all'. */
export function toggledBranch(chosen: readonly string[] | 'all', name: string): string[] | 'all' {
  const now = chosen === 'all' ? [] : chosen;
  const next = now.includes(name) ? now.filter((one) => one !== name) : [...now, name];
  return next.length ? next : 'all';
}

/** What the Branches button says. */
export function branchesLabel(chosen: readonly string[] | 'all'): string {
  if (chosen === 'all') return 'All branches';
  return chosen.length === 1 ? chosen[0]! : `${chosen.length} branches`;
}
