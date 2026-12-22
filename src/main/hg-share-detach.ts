// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts removes a worktree folder's checkout with Git when the folder is detached with it. A share's folder
// is removed here instead, under the same rule as the Worktrees view: not with work of its own unless forced.

import { dropRecord, removeShareFolder, sharedSource } from './hg-share-repo';
import { workAtRisk } from './hg-share-state';
import { fieldOf } from '../common/unknown-values';

/** What projects.ts calls of git.ts to remove a checkout: (repository, folder, { force }). */
interface GitRemoval {
  worktreeRemove: (...args: unknown[]) => Promise<unknown>;
  isDirtyWorktreeError: (err: unknown) => boolean;
}

async function removeShare(folder: string, source: string, force: boolean): Promise<void> {
  if (!force) {
    const { what } = await workAtRisk(folder);
    if (what) throw Object.assign(new Error(`it has ${what}`), { shareAtRisk: true });
  }
  removeShareFolder(folder, source);
  dropRecord(source, folder);
}

/** `git` as it is for a Git worktree; for a share, its removal. Everything else is read from `git` when used. */
function shareAware<G extends GitRemoval>(git: G): G {
  const worktreeRemove: GitRemoval['worktreeRemove'] = (...args) => {
    const [, target, opts] = args;
    const source = sharedSource(String(target));
    return source === null ? git.worktreeRemove(...args) : removeShare(String(target), source, !!fieldOf(opts, 'force'));
  };
  const isDirtyWorktreeError = (err: unknown): boolean => fieldOf(err, 'shareAtRisk') === true || git.isDirtyWorktreeError(err);
  return Object.create(git, { worktreeRemove: { value: worktreeRemove }, isDirtyWorktreeError: { value: isDirtyWorktreeError } }) as G;
}

export { shareAware };
