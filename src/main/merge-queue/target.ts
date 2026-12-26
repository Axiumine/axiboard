// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The branches a queue can land on, as git knows them: never the one that happens to be checked out.

import type { RunGit } from './worktree-git';

const HEAD_REF = 'refs/remotes/origin/HEAD';

async function localHead(git: RunGit, root: string): Promise<string | null> {
  const { code, stdout } = await git(['symbolic-ref', '--short', HEAD_REF], root);
  return code === 0 ? stdout.trim().replace(/^origin\//, '') : null;
}

/** The default branch of origin, as its HEAD says it here or on the remote; null when neither does. */
export async function defaultBranch(git: RunGit, root: string): Promise<string | null> {
  const local = await localHead(git, root);
  if (local !== null) return local;
  const { stdout } = await git(['ls-remote', '--symref', 'origin', 'HEAD'], root);
  return /^ref: refs\/heads\/(.+)\tHEAD$/m.exec(stdout)?.[1] ?? null;
}

/**
 * The branch the program finds for `target_branch = "auto"`, when that does not hang on the branch checked out: the
 * HEAD of origin, else its main or master.
 */
export async function autoTarget(git: RunGit, root: string): Promise<string | null> {
  const local = await localHead(git, root);
  if (local !== null) return local;
  for (const branch of ['main', 'master']) {
    if ((await git(['rev-parse', '--verify', '--quiet', `refs/remotes/origin/${branch}`], root)).code === 0) return branch;
  }
  return null;
}
