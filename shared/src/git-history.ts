// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph's history (get-project-git-graph): the rows the graph lays out.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import type { GraphCommit, Stash, Uncommitted } from './remote/dto-git';

/** `stashRef`: what a stash is asked by when it is not stash@{index}, a Mercurial shelve's name. */
type HistoryRow = GraphCommit & { kind: 'commit' | 'stash' | 'uncommitted'; stashIndex?: number | null; stashRef?: string; changeCount?: number };

/** The hash of the Uncommitted Changes row: the working tree. */
const UNCOMMITTED_HASH = '#uncommitted';

const timeOf = (row: { commitDate?: string; authorDate?: string }): number => new Date(row.commitDate || row.authorDate || 0).getTime();

function stashRow(stash: Stash): HistoryRow {
  return {
    hash: stash.hash,
    shortHash: stash.hash.slice(0, 8),
    parents: stash.baseCommitHash ? [stash.baseCommitHash] : [],
    authorName: '',
    authorEmail: '',
    authorDate: stash.date,
    commitDate: stash.date,
    subject: stash.message || '',
    kind: 'stash',
    stashIndex: stash.index,
    ...(stash.ref ? { stashRef: stash.ref } : {}),
  };
}

/** Each stash where its date falls, never below the commit it was taken from. */
function placeStashes(list: HistoryRow[], stashes: readonly Stash[]): void {
  for (const stash of stashes.map(stashRow).sort((a, b) => timeOf(a) - timeOf(b))) {
    const base = stash.parents[0] ? list.findIndex((c) => c.hash === stash.parents[0]) : -1;
    // Its base commit is not loaded yet: it waits for Load More.
    if (base === -1) continue;
    let at = list.findIndex((c) => timeOf(c) < timeOf(stash));
    if (at === -1 || at > base) at = base;
    list.splice(at, 0, stash);
  }
}

function uncommittedRow({ changeCount }: Uncommitted, headHash: string | null): HistoryRow {
  const now = new Date().toISOString();
  return {
    hash: UNCOMMITTED_HASH,
    shortHash: '',
    parents: headHash ? [headHash] : [],
    authorName: '*',
    authorEmail: '',
    authorDate: now,
    commitDate: now,
    subject: `Uncommitted Changes (${changeCount || 0})`,
    kind: 'uncommitted',
    changeCount: changeCount || 0,
  };
}

/** Commits as git listed them, with each stash where its date falls and uncommitted changes on top. */
function buildLayoutInput(commits: readonly GraphCommit[], stashes: readonly Stash[], uncommitted: Uncommitted | null, headHash: string | null): HistoryRow[] {
  const list: HistoryRow[] = commits.map((c) => ({ ...c, kind: 'commit' }));
  placeStashes(list, stashes);
  if (uncommitted) list.unshift(uncommittedRow(uncommitted, headHash));
  return list;
}

export type { HistoryRow };

export { UNCOMMITTED_HASH, buildLayoutInput };
