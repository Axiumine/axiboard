// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-share-wiring.ts — the Worktrees IPC over both version controls. A call with a project id scoped to Mercurial
// (shared/src/vcs-id.ts) goes to the shares; any other to Git's worktrees, as before.

import * as worktrees from './worktrees';
import * as shares from './hg-shares';
import { trustingScoped } from './vcs-trust';
import type { TrustingNewFolders } from './vcs-trust';
import { inGitRepo } from './vcs-detect';
import { hgRootOf } from './hg-status';
import { splitVcsId } from '../../shared/src/vcs-id';
import type { WorktreeInitContext, CreateWorktreeSpec } from './worktrees';

/** Either side's function, whatever it takes. */
type Twin = (...args: never[]) => unknown;

/** A call of the Worktrees view: the shares' twin for a scoped id (with the project's own), else Git's. */
function route(git: Twin, hg: Twin) {
  return (id: unknown, ...rest: unknown[]): unknown => {
    const { vcs, projectId } = splitVcsId(id);
    const answer: unknown = vcs === 'hg' ? Reflect.apply(hg, undefined, [projectId, ...rest]) : Reflect.apply(git, undefined, [id, ...rest]);
    return answer;
  };
}

const routed = {
  listProjectWorktrees: route(worktrees.listProjectWorktrees, shares.listProjectWorktrees),
  getSettings: route(worktrees.getSettings, shares.getSettings),
  setSettings: route(worktrees.setSettings, shares.setSettings),
  listRepoBranches: route(worktrees.listRepoBranches, shares.listRepoBranches),
  suggestWorktreePath: route(worktrees.suggestWorktreePath, shares.suggestWorktreePath),
  runPostCreate: route(worktrees.runPostCreate, shares.runPostCreate),
  removeWorktree: route(worktrees.removeWorktree, shares.removeWorktree),
  deleteBranch: route(worktrees.deleteBranch, shares.deleteBranch),
  mergedWorktrees: route(worktrees.mergedWorktrees, shares.mergedWorktrees),
  lockWorktree: route(worktrees.lockWorktree, shares.lockWorktree),
  unlockWorktree: route(worktrees.unlockWorktree, shares.unlockWorktree),
  moveWorktree: route(worktrees.moveWorktree, shares.moveWorktree),
  repairWorktrees: route(worktrees.repairWorktrees, shares.repairWorktrees),
  prunePreview: route(worktrees.prunePreview, shares.prunePreview),
  pruneWorktrees: route(worktrees.pruneWorktrees, shares.pruneWorktrees),
  attachToProject: route(worktrees.attachToProject, shares.attachToProject),
  detachFromProject: route(worktrees.detachFromProject, shares.detachFromProject),
  worktreeChanges: route(worktrees.worktreeChanges, shares.worktreeChanges),
  worktreeFileDiff: route(worktrees.worktreeFileDiff, shares.worktreeFileDiff),
};

/** A plain id is Git's, but for a folder only Mercurial has: an agent's start_session names no version control. */
function forHg(id: string, folder: string | undefined): { hg: boolean; projectId: string } {
  const { vcs, projectId } = splitVcsId(id);
  const hgOnly = !!folder && !inGitRepo(folder) && hgRootOf(folder) !== null;
  return { hg: vcs === 'hg' || hgOnly, projectId };
}

function createWorktree(id: string, spec: CreateWorktreeSpec = {}) {
  const { hg, projectId } = forHg(id, spec.repoPath);
  return hg ? shares.createWorktree(projectId, spec) : worktrees.createWorktree(id, spec);
}

/** main.ts's new worktree, of the tab and of an agent's start_session: what it attaches is trusted. */
function creating(trusting: TrustingNewFolders) {
  return trustingScoped(trusting)((id: string, spec?: CreateWorktreeSpec | null) => createWorktree(id, spec || {}));
}

function init(context: WorktreeInitContext): void {
  worktrees.init(context);
  shares.init(context);
}

const worktreesByVcs = { ...routed, init, createWorktree, creating };

export { worktreesByVcs };
