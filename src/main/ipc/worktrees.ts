// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Worktrees tab: a project's worktrees and their settings, branches and
// paths, a new worktree (main.js's createProjectWorktree, which an agent's
// start_session uses too), and removing, locking, moving, repairing, pruning,
// attaching and comparing one. worktrees.js checks every path against the
// project's repositories itself. Moved from main.js unchanged; register() is
// called where main.js registered the handlers, and main.js's state is read
// through `get` when a page asks.

import type { IpcMainLike, Wrappers } from './handler-types';

type Method = (...args: unknown[]) => unknown;

/** main.js's trustingNewFolders(): the folders a project gained are trusted for Claude Code. */
type TrustingNewFolders = <A extends unknown[]>(fn: (id: unknown, ...args: A) => unknown) => (id: unknown, ...args: A) => Promise<unknown>;

export interface WorktreesWrappers extends Pick<Wrappers, 'guarded'> {
  trustingNewFolders: TrustingNewFolders;
  createProjectWorktree: (id: unknown, spec: unknown) => Promise<unknown>;
}

export interface WorktreesDeps {
  worktrees: Record<
    | 'listProjectWorktrees' | 'getSettings' | 'setSettings' | 'listRepoBranches' | 'suggestWorktreePath' | 'runPostCreate'
    | 'removeWorktree' | 'deleteBranch' | 'mergedWorktrees' | 'lockWorktree' | 'unlockWorktree' | 'moveWorktree'
    | 'repairWorktrees' | 'prunePreview' | 'pruneWorktrees' | 'attachToProject' | 'detachFromProject' | 'worktreeChanges'
    | 'worktreeFileDiff',
    Method
  >;
}

export function register(ipcMain: IpcMainLike, { guarded, trustingNewFolders, createProjectWorktree }: WorktreesWrappers, get: () => WorktreesDeps): void {
  const wtPath = (value: unknown) => String(value || '');
  ipcMain.handle('get-project-worktrees', guarded((id: unknown) => get().worktrees.listProjectWorktrees(id)));
  ipcMain.handle('get-worktree-settings', guarded((id: unknown) => get().worktrees.getSettings(id)));
  ipcMain.handle('set-worktree-settings', guarded((id: unknown, patch: unknown) => get().worktrees.setSettings(id, patch || {})));
  ipcMain.handle('list-worktree-branches', guarded((id: unknown, repoPath: unknown) => get().worktrees.listRepoBranches(id, wtPath(repoPath))));
  ipcMain.handle('suggest-worktree-path', guarded((id: unknown, repoPath: unknown, ref: unknown) => get().worktrees.suggestWorktreePath(id, wtPath(repoPath), String(ref || ''))));
  ipcMain.handle('worktree-create', guarded(createProjectWorktree));
  ipcMain.handle('worktree-run-post-create', guarded((id: unknown, worktreePath: unknown) => get().worktrees.runPostCreate(id, wtPath(worktreePath))));
  ipcMain.handle('worktree-remove', guarded((id: unknown, worktreePath: unknown, opts: unknown) => get().worktrees.removeWorktree(id, wtPath(worktreePath), opts || {})));
  ipcMain.handle('worktree-delete-branch', guarded((id: unknown, repoPath: unknown, branch: unknown, opts: unknown) => get().worktrees.deleteBranch(id, wtPath(repoPath), String(branch || ''), opts || {})));
  ipcMain.handle('worktree-merged', guarded((id: unknown, repoPath: unknown, base: unknown) => get().worktrees.mergedWorktrees(id, wtPath(repoPath), String(base || ''))));
  ipcMain.handle('worktree-lock', guarded((id: unknown, worktreePath: unknown, reason: unknown) => get().worktrees.lockWorktree(id, wtPath(worktreePath), String(reason || ''))));
  ipcMain.handle('worktree-unlock', guarded((id: unknown, worktreePath: unknown) => get().worktrees.unlockWorktree(id, wtPath(worktreePath))));
  ipcMain.handle('worktree-move', guarded(trustingNewFolders((id: unknown, worktreePath: unknown, newPath: unknown) => get().worktrees.moveWorktree(id, wtPath(worktreePath), wtPath(newPath)))));
  ipcMain.handle('worktree-repair', guarded((id: unknown, repoPath: unknown, paths: unknown) => get().worktrees.repairWorktrees(id, wtPath(repoPath), Array.isArray(paths) ? paths.map(String) : [])));
  ipcMain.handle('worktree-prune-preview', guarded((id: unknown, repoPath: unknown) => get().worktrees.prunePreview(id, wtPath(repoPath))));
  ipcMain.handle('worktree-prune', guarded((id: unknown, repoPath: unknown, opts: unknown) => get().worktrees.pruneWorktrees(id, wtPath(repoPath), opts || {})));
  ipcMain.handle('worktree-attach', guarded(trustingNewFolders((id: unknown, worktreePath: unknown) => get().worktrees.attachToProject(id, wtPath(worktreePath)))));
  ipcMain.handle('worktree-detach', guarded((id: unknown, worktreePath: unknown) => get().worktrees.detachFromProject(id, wtPath(worktreePath))));
  ipcMain.handle('worktree-changes', guarded((id: unknown, worktreePath: unknown) => get().worktrees.worktreeChanges(id, wtPath(worktreePath))));
  ipcMain.handle('worktree-file-diff', guarded((id: unknown, worktreePath: unknown, filePath: unknown) => get().worktrees.worktreeFileDiff(id, wtPath(worktreePath), String(filePath || ''))));
}
