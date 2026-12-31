// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worktree of one trial: the repository as it was at the case's commit, in a folder of the app's own, removed
// after. The hooks of the repository are not run to make it.

import { readFile, rm, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { isSecretPath } from '../../../common/factory/escalation';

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

/**
 * The file that says which repository the worktree is of, kept before the session and put back after it: one the
 * session wrote could give the app's own git a configuration that runs a program, outside the session's limits.
 */
export async function keepPointer(dir: string): Promise<() => Promise<void>> {
  const file = path.join(dir, '.git');
  const text = await readFile(file, 'utf8');
  return async () => {
    await rm(file, { recursive: true, force: true });
    await writeFile(file, text);
  };
}

/** What the session changed: every file, new ones too. */
export async function changesOf(git: Git, dir: string, commit: string): Promise<string> {
  await git([...NO_HOOKS, 'add', '-A'], dir);
  const names = (await git(['diff', '--cached', '--no-renames', '--name-only', '-z', commit], dir)).split('\0').filter(Boolean);
  // A file that may hold secrets is neither searched nor shown to a judge.
  const shown = names.filter((name) => !isSecretPath(name)).map((name) => `:(top,literal)${name}`);
  if (!shown.length) return '';
  const diff = await git(['-c', 'core.quotePath=false', 'diff', '--cached', ...PLAIN_DIFF, commit, '--', ...shown], dir);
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
