// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bringing the main checkout up to what has landed: only when it is clean and on the target branch, and only forward.

import { ignoredInTheWay } from './worktree-git';
import type { RunGit } from './worktree-git';

export interface RootState {
  state: 'synced' | 'dirty' | 'other-branch' | 'diverged' | 'failed';
  message: string | null;
}

const left = (state: RootState['state'], message: string): RootState => ({ state, message: `The main folder was not updated: ${message}` });

export async function syncRoot(git: RunGit, root: string, target: string): Promise<RootState> {
  const branch = (await git(['symbolic-ref', '--quiet', '--short', 'HEAD'], root)).stdout.trim();
  if (branch !== target) return left('other-branch', `it is on ${branch || 'no branch'}, and the queue lands on ${target}.`);
  const status = await git(['status', '--porcelain'], root);
  if (status.code !== 0 || status.stdout.trim()) return left('dirty', 'it has changes that are not committed.');
  const ref = `refs/remotes/origin/${target}`;
  if ((await git(['fetch', '--quiet', 'origin', `+refs/heads/${target}:${ref}`], root)).code !== 0) return left('failed', 'origin could not be reached.');
  const ignored = await ignoredInTheWay(git, root, ref);
  if (ignored.length) return left('dirty', `it would overwrite ${ignored.join(', ')}, which git ignores.`);
  if ((await git(['merge', '--ff-only', '--no-overwrite-ignore', '--quiet', ref], root)).code !== 0) return left('diverged', `${target} has commits that origin does not have.`);
  return { state: 'synced', message: null };
}

/** The first look of the app: the folder is brought up only when what was fetched before is not in its branch. */
export async function catchUpRoot(git: RunGit, root: string, target: string): Promise<RootState> {
  const { code } = await git(['merge-base', '--is-ancestor', `refs/remotes/origin/${target}`, `refs/heads/${target}`], root);
  return code === 1 ? syncRoot(git, root, target) : { state: 'synced', message: null };
}
