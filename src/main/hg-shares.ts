// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-shares.ts — the Mercurial twins of what ipc/worktrees.ts calls on worktrees.ts: the same arguments and the
// same shapes, so the Worktrees view lists a repository's shares. Listing is in hg-share-list.ts, making one in
// hg-share-create.ts, removing and moving in hg-share-remove.ts, the changes panel in hg-share-changes.ts.
//
// The Worktrees settings are the project's own, one set for Git and Mercurial. What Mercurial has no way to do
// with a share (lock it, repair it, prune records it does not keep) answers so.

import { ctx, folderOf, isProjectFolder, requireProjectRepository } from './hg-share-list';
import { headOf } from './hg-share-state';

/** Attach a share to the project: the main working copy as it is, a share as a worktree folder. */
async function attachToProject(projectId: string, sharePath: unknown) {
  const found = await requireProjectRepository(projectId, sharePath);
  if (folderOf(found)) return { ok: true, alreadyAttached: true };
  if (isProjectFolder(found.project, found.path)) return { error: 'The project folder is part of the project already' };
  if (found.isMain) return ctx().projects.attachFolder(projectId, { path: found.path, mode: 'in-place' });
  const { bookmark } = await headOf(found.path);
  return ctx().projects.registerWorktreeFolder(projectId, { path: found.path, sourcePath: found.source, branch: bookmark });
}

/** Detach a share from the project; its folder stays. */
async function detachFromProject(projectId: string, sharePath: unknown) {
  const folder = folderOf(await requireProjectRepository(projectId, sharePath));
  return folder ? ctx().projects.detachFolder(projectId, folder.path) : { ok: true };
}

const cannot = (what: string) => (): Promise<{ error: string }> => Promise.resolve({ error: `Mercurial ${what}` });

const lockWorktree = cannot('cannot lock a share');
const unlockWorktree = cannot('cannot lock a share');
const repairWorktrees = cannot('has nothing to repair a share with: make a new one from the repository');
const prunePreview = cannot('keeps no records of shares to prune: remove a missing one from its menu');
const pruneWorktrees = cannot('keeps no records of shares to prune: remove a missing one from its menu');

export { attachToProject, detachFromProject, lockWorktree, unlockWorktree, repairWorktrees, prunePreview, pruneWorktrees };
export { init, listProjectWorktrees } from './hg-share-list';
export { createWorktree, suggestWorktreePath, listRepoBranches, runPostCreate } from './hg-share-create';
export { removeWorktree, deleteBranch, mergedWorktrees, moveWorktree } from './hg-share-remove';
export { worktreeChanges, worktreeFileDiff } from './hg-share-changes';
export { getSettings, setSettings } from './worktrees';
