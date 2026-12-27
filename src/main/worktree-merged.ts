// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab's "Remove merged": which worktrees are on a branch that is merged, how that is known, and the check
// made again right before one goes. Three proofs, the first that holds: git's history; the content, which is in the base
// already (a squash or a rebase writes other commits, so the history does not say it); a pull request that GitHub merged
// at the commit the branch is on. What cannot be read proves nothing.

import fs from 'fs';
import { mapLimit } from './disk-usage';
import * as git from './git';
import { mergedPullRequests } from './pull-request-merged';
import type { BranchAt } from './pull-request-merged';
import { messageOf } from '../common/unknown-values';
import type { GitWorktree } from './worktrees';

const AT_ONCE = 6;

/** How a branch that the history does not show as merged is known to be. */
export interface MergeProof {
  mergedBy: 'content' | 'pull-request';
  pullRequest?: number;
}

/** What the list said of a branch: its worktree goes only while it still holds. */
export interface MergedClaim {
  base: string;
  head: string;
}

interface Repository {
  mainPath: string;
  list: GitWorktree[];
}

const isDirectory = (p: string): boolean => !!fs.statSync(p, { throwIfNoEntry: false })?.isDirectory();

/** Whether merging the commit into the base would change nothing. git older than 2.38 cannot say. */
async function addsNothing(repo: string, { base, head }: MergedClaim, env?: NodeJS.ProcessEnv): Promise<boolean> {
  const opts = env ? [{ env }] : [];
  const [merged, tree] = await Promise.all([git.run(['merge-tree', '--write-tree', base, head], repo, ...opts), git.run(['rev-parse', '--verify', `${base}^{tree}`], repo, ...opts)]);
  return merged.split('\n')[0] === tree;
}

/** Whether every commit of its own is in the base under another name, even if the base changed the same lines later. */
async function everyCommitIsThere(repo: string, { base, head }: MergedClaim, env?: NodeJS.ProcessEnv): Promise<boolean> {
  return (await git.run(['rev-list', '--count', '--cherry-pick', '--right-only', `${base}...${head}`, '--'], repo, ...(env ? [{ env }] : []))) === '0';
}

/**
 * Whether all that the commit brings is in the base already, as after a squash or a rebase. What cannot be read proves
 * nothing. `env` can say where git writes the trees it compares, and that it fetches nothing for it.
 */
export async function isContentIn(repo: string, base: string, head: string, env?: NodeJS.ProcessEnv): Promise<boolean> {
  // A merge with conflicts fails: it proves nothing.
  if (await addsNothing(repo, { base, head }, env).catch(() => false)) return true;
  return everyCommitIsThere(repo, { base, head }, env).catch(() => false);
}

/** "origin/main" is "main" to a pull request, and to the branch that is not to be removed. */
export async function localNameOf(repo: string, base: string): Promise<string> {
  const remote = (await git.listBranches(repo)).remote.find((item) => item.name === base);
  return remote ? base.slice(remote.remote.length + 1) : base;
}

/** The proof for each branch that has one, by name, and why GitHub could not be asked, when it could not. */
async function proofsOf(repo: string, base: string, branches: BranchAt[]): Promise<{ proofs: Map<string, MergeProof>; error?: string }> {
  const proofs = new Map<string, MergeProof>();
  await mapLimit(branches, AT_ONCE, async ({ branch, head }) => {
    if (await isContentIn(repo, base, head)) proofs.set(branch, { mergedBy: 'content' });
  });
  const { found, error } = await mergedPullRequests(
    repo,
    await localNameOf(repo, base),
    branches.filter((item) => !proofs.has(item.branch)),
  );
  for (const [branch, pullRequest] of found) proofs.set(branch, { mergedBy: 'pull-request', pullRequest });
  return { proofs, ...(error && { error }) };
}

/**
 * Whether a branch has no commits of its own (its reflog holds only its creation): most likely a worktree just made, not
 * finished work, so the renderer does not tick it. Without a reflog, a branch still at the base's tip counts.
 */
export async function isFresh(repo: string, item: GitWorktree, baseTip: string): Promise<boolean> {
  const log = await git.run(['log', '-g', '--format=%H', `refs/heads/${item.branch}`, '--'], repo).catch(() => null);
  if (log) return log.split('\n').filter(Boolean).length <= 1;
  return !!baseTip && item.head === baseTip;
}

/** Whether it can go now: it must exist, be clean and not be locked. */
async function stateOf(item: GitWorktree): Promise<{ exists: boolean; dirty: boolean; reason: string }> {
  if (!isDirectory(item.path)) return { exists: false, dirty: false, reason: 'Folder missing: prune it instead' };
  const status = await git.status(item.path).catch(() => null);
  const dirty = !!status?.dirty;
  if (item.locked) return { exists: true, dirty, reason: 'Locked' };
  return { exists: true, dirty, reason: dirty ? 'Uncommitted changes' : '' };
}

/** The worktrees whose branch is merged into `wanted` (left empty, the repository's default branch), each with whether it can go now. */
export async function listMerged({ mainPath, list }: Repository, wanted: unknown) {
  const base = (typeof wanted === 'string' && wanted.trim()) || (await git.defaultBranch(mainPath));
  if (!base) return { error: 'This repository has no main or master branch: pick a base branch' };
  let merged: Set<string>;
  try {
    merged = new Set(await git.mergedBranches(mainPath, base));
  } catch (err) {
    return { error: messageOf(err) };
  }
  const baseLocal = await localNameOf(mainPath, base);
  const others = list.filter((item) => !item.isMain && item.branch && item.branch !== baseLocal);
  const { proofs, error } = await proofsOf(
    mainPath,
    base,
    others.filter((item) => !merged.has(item.branch)),
  );
  const baseTip = await git.run(['rev-parse', '--verify', '--quiet', `${base}^{commit}`], mainPath).catch(() => '');
  const candidates = others.filter((item) => merged.has(item.branch) || proofs.has(item.branch));
  const worktrees = await mapLimit(candidates, AT_ONCE, async (item) => {
    const proof = proofs.get(item.branch);
    const { reason, ...state } = await stateOf(item);
    const fresh = !proof && (await isFresh(mainPath, item, baseTip));
    return { path: item.path, branch: item.branch, ...state, locked: item.locked, eligible: !reason, reason, fresh, ...(proof && { ...proof, head: item.head }) };
  });
  return { ok: true, base, worktrees, ...(error && { note: `Pull requests could not be checked: ${error}` }) };
}

/** Why a worktree listed as merged must stay after all, or '' when what the list said still holds. */
export async function mergedNoMore(repo: string, { branch, head }: BranchAt, claim: MergedClaim): Promise<string> {
  if (head !== claim.head) return `${branch} has other commits since the list was made: the worktree was kept`;
  const { proofs } = await proofsOf(repo, claim.base, [{ branch, head }]);
  return proofs.has(branch) ? '' : `${branch} is no longer known to be merged into ${claim.base}: the worktree was kept`;
}

/** Delete a branch that git does not see as merged, only while it is on the commit that was checked. */
export async function deleteMergedBranch(repo: string, branch: string, head: string): Promise<void> {
  await git.run(['update-ref', '-d', `refs/heads/${branch}`, head], repo);
  // Its upstream, as `git branch -d` does; most branches of an agent have none.
  await git.run(['config', '--remove-section', `branch.${branch}`], repo).catch(() => {});
}
