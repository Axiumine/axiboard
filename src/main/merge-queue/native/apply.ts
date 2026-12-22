// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Putting one queued commit on top of the drain's worktree: merged, or its own commits picked one by one, those
// already there left out.

import { QueueError } from '../engine';
import { say } from './repo';
import type { Repo } from './repo';

/** The files in conflict, or null when the commit went on. */
export type Applied = string[] | null;

const conflicted = async ({ git }: Repo, folder: string): Promise<string[]> =>
  (await git(['diff', '--name-only', '--diff-filter=U', '-z'], folder)).stdout.split('\0').filter(Boolean);

/** A solution git recorded for a conflict would be applied here, and leave a failed merge with no file in conflict. */
const PLAIN = ['-c', 'rerere.enabled=false'];

const broken = (command: string, stderr: string): QueueError =>
  new QueueError('failed', `git ${command} failed in the queue's worktree: ${stderr.trim().slice(0, 500)}`);

async function merge(repo: Repo, folder: string, commit: string): Promise<Applied> {
  const { code, stderr } = await repo.git([...PLAIN, 'merge', '--no-ff', '--no-edit', commit], folder);
  if (code === 0) return null;
  const files = await conflicted(repo, folder);
  // Without a file in conflict it is not the commit that is wrong: a hook or the signing refused.
  if (!files.length) throw broken('merge', stderr);
  await say(repo.git, folder, ['merge', '--abort']);
  return files;
}

async function pick(repo: Repo, folder: string, commit: string): Promise<Applied> {
  const listed = await say(repo.git, folder, ['cherry', 'HEAD', commit]);
  for (const line of listed.split('\n').filter(one => one.startsWith('+ '))) {
    const { code, stderr } = await repo.git([...PLAIN, 'cherry-pick', '--allow-empty', line.slice(2)], folder);
    if (code === 0) continue;
    const files = await conflicted(repo, folder);
    const empty = !files.length && (await repo.git(['diff', '--cached', '--quiet'], folder)).code === 0;
    await repo.git(['cherry-pick', '--abort'], folder);
    // A commit whose change is there already, in other words, has nothing left to pick.
    if (empty && /empty|nothing to commit/i.test(stderr)) continue;
    if (!files.length) throw broken('cherry-pick', stderr);
    return files;
  }
  return null;
}

export function applyCommit(repo: Repo, folder: string, commit: string, strategy: 'merge' | 'cherry-pick'): Promise<Applied> {
  return strategy === 'merge' ? merge(repo, folder, commit) : pick(repo, folder, commit);
}
