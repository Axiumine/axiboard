// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The jumps of the History: to the checked-out commit and to the next or previous stash in the list; up and down a branch
// while a commit is open.
import { computeGitGraphLayout } from '@axiboard/shared/git-graph-layout';
import { branchNeighbor } from '@axiboard/shared/git-graph-rows';
import type { RepoRow } from '@axiboard/shared/git-multi-history';

/** The next match after `from` going `dir`, round again at the end; -1 when nothing matches. */
export function nextAt<T>(items: readonly T[], from: number, dir: 1 | -1, matches: (item: T) => boolean): number {
  const found = items.flatMap((item, at) => (matches(item) ? [at] : []));
  const next = dir > 0 ? found.find((at) => at > from) : found.findLast((at) => at < from);
  return next ?? (dir > 0 ? found[0] : found.at(-1)) ?? -1;
}

export interface Walk {
  /** The commit next to this one along the graph: its child or its parent; across a fork or a merge with `other`. */
  readonly near: (hash: string, newer: boolean, other: boolean) => string | null;
  /** Opens that commit in its place. */
  readonly go: (hash: string) => void;
}

/** The walk over the loaded rows of one repository. */
export function neighbourIn(rows: readonly RepoRow[], folder: string): Walk['near'] {
  return (hash, newer, other) => {
    const here = rows.find((row) => row.folder === folder && row.sha === hash);
    if (!here) return null;
    const walk = { rows, layout: computeGitGraphLayout([...rows], 'date') };
    const key = branchNeighbor(walk, here.hash, newer ? -1 : 1, other);
    // The Uncommitted Changes are no commit to open.
    return rows.find((row) => row.hash === key && row.kind !== 'uncommitted')?.sha ?? null;
  };
}
