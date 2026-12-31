// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worktree of one trial: the repository as it was at the case's commit, in a folder of the app's own, removed
// after. The hooks of the repository are not run to make it.

import { rm } from 'node:fs/promises';

/** git as the app runs it (git-exec.ts): its trimmed answer, or an error with git's own words. */
export type Git = (args: string[], cwd: string) => Promise<string>;

const NO_HOOKS = ['-c', 'core.hooksPath=/dev/null'];
const PLAIN_DIFF = ['--no-ext-diff', '--no-textconv', '--no-color'];
/** How much of a diff is read: past it, what is looked for and judged is the start. */
const DIFF_MAX = 200_000;

/** The full id of the commit `ref` names, or a refusal in the user's words. */
export async function commitAt(git: Git, folder: string, ref: string): Promise<string> {
  try {
    return await git(['rev-parse', '--verify', '--quiet', '--end-of-options', `${ref}^{commit}`], folder);
  } catch {
    throw new Error(`The repository has no commit “${ref}”. Fetch it first.`);
  }
}

export async function addWorktree(git: Git, folder: string, commit: string, dir: string): Promise<void> {
  await git([...NO_HOOKS, 'worktree', 'add', '--detach', dir, commit], folder);
}

/** What the session changed: every file, new ones too. */
export async function changesOf(git: Git, dir: string, commit: string): Promise<string> {
  await git([...NO_HOOKS, 'add', '-A'], dir);
  const diff = await git(['diff', '--cached', ...PLAIN_DIFF, commit], dir);
  return diff.slice(0, DIFF_MAX);
}

/** Never fails: what git cannot remove is removed as a folder, and forgotten by git at its next prune. */
export async function removeWorktree(git: Git, folder: string, dir: string): Promise<void> {
  try {
    await git(['worktree', 'remove', '--force', dir], folder);
  } catch {
    await rm(dir, { recursive: true, force: true });
    await git(['worktree', 'prune'], folder).catch(() => '');
  }
}
