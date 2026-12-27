// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worktree a drain verifies in: made for it and taken away after, under the queue's own folder. One that cannot
// be deleted (on Windows a program may still hold a file) is left for a later drain.

import crypto from 'crypto';
import fs from 'fs';
import path from 'path';
import { say } from './repo';
import type { Repo } from './repo';

const PREFIX = 'work-';

async function remove({ git, root }: Repo, folder: string): Promise<void> {
  const forget = () => git(['worktree', 'remove', '--force', '--force', folder], root);
  if ((await forget()).code === 0) return;
  try {
    fs.rmSync(folder, { recursive: true, force: true, maxRetries: 5, retryDelay: 100 });
  } catch {
    // Left for a later drain.
    return;
  }
  // With the folder gone, what is left is git's record of it.
  await forget();
}

/** Removes the worktrees of drains that are over: only the holder of the drain's lock may. */
export async function removeScratch(repo: Repo): Promise<void> {
  const { stdout } = await repo.git(['worktree', 'list', '--porcelain', '-z'], repo.root);
  const recorded = stdout
    .split('\0')
    .filter((line) => line.startsWith('worktree '))
    .map((line) => path.resolve(line.slice('worktree '.length)));
  const there = fs.existsSync(repo.dir) ? fs.readdirSync(repo.dir).map((name) => path.join(repo.dir, name)) : [];
  const ours = [...new Set([...recorded, ...there])].filter((folder) => path.dirname(folder) === path.resolve(repo.dir) && path.basename(folder).startsWith(PREFIX));
  for (const folder of ours) await remove(repo, folder);
}

/** A new worktree at `commit`, on no branch. */
export async function makeScratch(repo: Repo, commit: string): Promise<string> {
  const folder = path.join(repo.dir, `${PREFIX}${crypto.randomBytes(4).toString('hex')}`);
  await say(repo.git, repo.root, ['worktree', 'add', '--quiet', '--detach', folder, commit]);
  return folder;
}

/** The worktree as `commit` has it; what git ignores, such as installed packages, stays. */
export async function resetScratch({ git }: Repo, folder: string, commit: string): Promise<void> {
  await say(git, folder, ['reset', '--quiet', '--hard']);
  await say(git, folder, ['checkout', '--quiet', '--force', '--detach', commit]);
  await say(git, folder, ['clean', '--quiet', '-fd']);
}
