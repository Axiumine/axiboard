// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bringing the main checkout up to what has landed: only when it is clean and on the target branch, and only forward.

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
  if ((await git(['merge', '--ff-only', '--quiet', ref], root)).code !== 0) return left('diverged', `${target} has commits that origin does not have.`);
  return { state: 'synced', message: null };
}
