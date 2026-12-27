// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the merge queue asks git itself about a session's worktree. It is brought up to date with a merge, never with a
// rebase: the agents' guard stops a rebase, and a conflict left by a merge is solved and committed as usual.

import fs from 'fs';
import path from 'path';
import type { GitOutput } from '../factory/git-run';
import { QueueError } from './engine';
import type { SyncResult } from './engine';

export type RunGit = (args: string[], folder: string) => Promise<GitOutput>;

/** The states of `git status` that are a conflict nobody has solved. */
const UNMERGED = new Set(['DD', 'AU', 'UD', 'UA', 'DU', 'AA', 'UU']);

async function say(git: RunGit, folder: string, args: string[]): Promise<string> {
  const { code, stdout, stderr } = await git(args, folder);
  if (code !== 0) throw new QueueError('failed', `git ${args[0]} failed: ${stderr.trim().slice(0, 500)}`);
  return stdout;
}

/** Refuses a worktree with a conflict to solve or with work that is not committed, naming the files. */
export async function requireClean(git: RunGit, folder: string): Promise<void> {
  const rows = (await say(git, folder, ['status', '--porcelain', '-z', '--no-renames'])).split('\0').filter(Boolean);
  const unmerged = rows.filter((row) => UNMERGED.has(row.slice(0, 2)));
  if (unmerged.length) {
    throw new QueueError(
      'conflict',
      'Solve the conflicts of this worktree and commit first.',
      unmerged.map((row) => row.slice(3)),
    );
  }
  if (rows.length)
    throw new QueueError(
      'dirty',
      'Commit the changes of this worktree first.',
      rows.map((row) => row.slice(3)),
    );
}

export async function commitOf(git: RunGit, folder: string, ref: string): Promise<string> {
  return (await say(git, folder, ['rev-parse', '--verify', ref])).trim();
}

/** The files `ref` adds that are here already without being committed: the ones git ignores, which a merge overwrites. */
export async function ignoredInTheWay(git: RunGit, folder: string, ref: string): Promise<string[]> {
  const added = (await git(['diff', '--name-only', '--no-renames', '--diff-filter=A', '-z', `HEAD...${ref}`], folder)).stdout.split('\0').filter(Boolean);
  if (!added.length) return [];
  // The names are from the top of the worktree, which `folder` may be inside.
  const top = (await git(['rev-parse', '--show-toplevel'], folder)).stdout.trim();
  const found: string[] = [];
  for (const file of added) {
    if (fs.existsSync(path.join(top, file)) && (await git(['cat-file', '-e', `HEAD:${file}`], folder)).code !== 0) found.push(file);
  }
  return found;
}

/** The merge of `ref` into the worktree. A conflict stays in the files, to be solved there. */
async function merge(git: RunGit, folder: string, ref: string): Promise<void> {
  const ignored = await ignoredInTheWay(git, folder, ref);
  if (ignored.length) {
    throw new QueueError('dirty', `Move these files away first, the merge would overwrite them: ${ignored.join(', ')}`, ignored);
  }
  const { code, stderr } = await git(['merge', '--no-edit', '--ff', '--no-overwrite-ignore', ref], folder);
  if (code === 0) return;
  // Unmerged files make this throw the conflict; without any, the merge failed for another reason.
  await requireClean(git, folder);
  throw new QueueError('failed', `git merge failed: ${stderr.trim().slice(0, 500)}`);
}

/** Merges the target branch, as the remote has it now when there is one, into the branch of the worktree. */
export async function mergeTarget(git: RunGit, folder: string, remote: string | null, branch: string): Promise<SyncResult> {
  await requireClean(git, folder);
  const ref = remote ? `refs/remotes/${remote}/${branch}` : `refs/heads/${branch}`;
  if (remote) await say(git, folder, ['fetch', '--quiet', '--', remote, `+refs/heads/${branch}:${ref}`]);
  const behindBefore = Number(await say(git, folder, ['rev-list', '--count', `HEAD..${ref}`]));
  if (behindBefore > 0) await merge(git, folder, ref);
  return { targetBranch: branch, targetCommit: await commitOf(git, folder, ref), headCommit: await commitOf(git, folder, 'HEAD'), behindBefore };
}
