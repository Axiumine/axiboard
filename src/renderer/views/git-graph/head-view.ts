// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is checked out in a repository of the Git Graph, from what was loaded of it. A leaf: it imports no module of the view.
import type { GgHeadView, GgRepo } from './types';

/** The branch a repository's list entry says is checked out, unless it is detached. */
const listedBranch = (repo: GgRepo | null | undefined): string | null => (repo && !repo.detached && repo.branch) || null;

/** The commit's short hash as the loaded History has it, or the start of the hash. */
function shortHashOf(view: GgHeadView, hash: string): string {
  // nosemgrep: ajinabraham.njsscan.crypto.timing_attack_node.node_timing_attack -- a commit's hash, which is no secret
  const commit = (view.rawCommits || []).find((c) => c.hash === hash);
  return (commit && commit.shortHash) || hash.slice(0, 8);
}

/** The checked-out branch of a repository: its name, "detached at <hash>", or null while it is not known. */
export function gitGraphHeadName(view: GgHeadView, repo?: GgRepo | null): string | null {
  const name = view.headBranchName || listedBranch(repo);
  if (name) return name;
  const hash = view.headHash || (repo && repo.head) || null;
  return hash ? `detached at ${shortHashOf(view, hash)}` : null;
}

/** The checked-out branch's upstream ("origin/main") in a repository's loaded refs, or null (detached, or none set). */
export function gitGraphHeadUpstream(view: GgHeadView): { branch: string; upstream: string } | null {
  const refs = view.refs;
  const head = ((refs && refs.heads) || []).find((h) => h.isHead);
  return head && head.name && head.upstream ? { branch: head.name, upstream: head.upstream } : null;
}
