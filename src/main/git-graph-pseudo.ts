// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Stashes and uncommitted changes as rows shaped like commits.

import type { GraphCommit, GraphStash, InterleaveOptions } from './git-graph-types';
import type { GraphUncommitted } from './git-graph-uncommitted';

// --- Pseudo-commit synthesis ---
//
// Turns a Stash/Uncommitted entry into a commit-shaped row for display. Not
// wired into getProjectGitGraph below: that endpoint's paging (skip/hasMore)
// is defined purely in terms of real commits, and the renderer already does
// its own equivalent merge once it has the real commits plus the separate
// `stashes`/`uncommitted` fields — doing it here too would show every stash
// and the working-tree row twice. Kept as a plain, independently-tested
// formatter in case a future single-page (non-paginated) endpoint wants the
// same row shape without re-deriving it.

export function synthesizeStashPseudoCommit(stash: GraphStash): GraphCommit {
  return {
    hash: stash.hash,
    shortHash: stash.hash.slice(0, 7),
    parents: stash.baseCommitHash ? [stash.baseCommitHash] : [],
    authorName: stash.branch ? `stash@{${stash.index}} on ${stash.branch}` : `stash@{${stash.index}}`,
    authorEmail: '',
    authorDate: stash.date,
    committerName: '',
    committerEmail: '',
    commitDate: stash.date,
    subject: stash.message,
    isHead: false,
    refs: { heads: [], remotes: [], tags: [] },
    kind: 'stash',
    stashIndex: stash.index,
  };
}

export function synthesizeUncommittedPseudoCommit(headHash: string | null | undefined, uncommitted: GraphUncommitted | null | undefined): GraphCommit {
  const now = new Date().toISOString();
  return {
    hash: '#uncommitted',
    shortHash: '#uncommit',
    parents: headHash ? [headHash] : [],
    authorName: '*',
    authorEmail: '',
    authorDate: now,
    committerName: '*',
    committerEmail: '',
    commitDate: now,
    subject: `Uncommitted Changes (${uncommitted ? uncommitted.changeCount : 0})`,
    isHead: false,
    refs: { heads: [], remotes: [], tags: [] },
    kind: 'uncommitted',
  };
}

/**
 * Merge stash/uncommitted pseudo-commits into the loaded commit window.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export function interleavePseudoCommits(commits: GraphCommit[], { stashes = [], uncommitted = null, headHash = null }: InterleaveOptions = {}): GraphCommit[] {
  const byHash = new Map(commits.map((c, i) => [c.hash, i]));
  const out = commits.slice();
  // Insert each stash directly above its base commit's row, when that base
  // commit is actually part of this loaded window. A stash whose base commit
  // is outside the current page is still reported in `stashes` (for the
  // stash list / menus) but is not mis-positioned into this page's rows —
  // a documented simplification, not silently wrong placement.
  const insertions: Array<{ at: number; commit: GraphCommit }> = [];
  for (const stash of stashes) {
    const pseudo = synthesizeStashPseudoCommit(stash);
    const idx = stash.baseCommitHash == null ? undefined : byHash.get(stash.baseCommitHash);
    if (idx !== undefined) insertions.push({ at: idx, commit: pseudo });
  }
  insertions.sort((a, b) => a.at - b.at);
  let offset = 0;
  for (const { at, commit } of insertions) {
    out.splice(at + offset, 0, commit);
    offset += 1;
  }
  if (uncommitted) {
    out.unshift(synthesizeUncommittedPseudoCommit(headHash, uncommitted));
  }
  return out;
}
