// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A commit that changes .mq.toml would change, once it lands, how the queue checks and lands every commit after it, the
// check and the user's approval with it: no such commit goes through the queue.

import type { QueueStatus } from './engine';
import { titleOf } from './outcome-text';
import type { RunGit } from './worktree-git';

/** Whether `commit` changes .mq.toml against what it forked from on the target branch. */
export async function changesConfig(git: RunGit, folder: string, target: string, commit: string): Promise<boolean> {
  const { code } = await git(['diff', '--quiet', `refs/remotes/origin/${target}...${commit}`, '--', ':(top).mq.toml'], folder);
  // 1 is "they differ"; anything else that is not 0 is a commit or a branch git does not know.
  return code === 1;
}

/** Why nothing is verified while such a commit waits, or null. */
export async function configChange(git: RunGit, root: string, { targetBranch, entries }: QueueStatus): Promise<string | null> {
  for (const entry of entries) {
    if ((entry.state !== 'queued' && entry.state !== 'verifying') || entry.commit === null) continue;
    if (await changesConfig(git, root, targetBranch, entry.commit)) {
      return `"${titleOf(entry)}" changes .mq.toml, which says how the queue checks and lands: nothing is verified until it is withdrawn.`;
    }
  }
  return null;
}
