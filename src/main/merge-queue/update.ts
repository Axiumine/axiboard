// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Bringing the target branch into a session's worktree with a merge, and saying what to do next, in one step.

import { QueueError } from './engine';
import type { QueueEngine } from './engine';
import type { RunGit } from './worktree-git';

export interface Update {
  state: 'up-to-date' | 'merged' | 'conflict';
  targetBranch: string | null;
  /** The files in conflict. */
  files: string[];
  nextStep: string;
}

const STEPS: Record<Update['state'], string> = {
  'up-to-date': 'Nothing to merge: go on, and send the commit when it is ready.',
  merged: 'Run the check in this worktree, then send the commit.',
  conflict: 'Solve the conflicts in these files, then run git add on them and git commit, and send the commit again.',
};

/** Refuses the main checkout, whose git folder is the repository's own. */
async function requireWorktree(git: RunGit, folder: string): Promise<void> {
  const { code, stdout } = await git(['rev-parse', '--path-format=absolute', '--git-dir', '--git-common-dir'], folder);
  if (code !== 0) throw new QueueError('not-a-repo', 'This folder is not in a git repository.');
  const [own, common] = stdout.trim().split('\n');
  if (own === common) throw new QueueError('refused', 'This is the main folder of the repository: work and update in a worktree.');
}

export async function updateFromTarget(engine: Pick<QueueEngine, 'sync'>, git: RunGit, folder: string): Promise<Update> {
  await requireWorktree(git, folder);
  try {
    const { targetBranch, behindBefore } = await engine.sync(folder);
    const state = behindBefore > 0 ? 'merged' : 'up-to-date';
    return { state, targetBranch, files: [], nextStep: STEPS[state] };
  } catch (err) {
    if (!(err instanceof QueueError) || err.code !== 'conflict') throw err;
    return { state: 'conflict', targetBranch: null, files: err.files, nextStep: STEPS.conflict };
  }
}
