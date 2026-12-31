// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// worktrees.js — the Worktrees tab: every git worktree of a project's repositories.
//
// A project attaches folders. Each one is a repository, sits inside one, or
// (like a workspace folder) holds several side by side. This module finds
// those repositories, lists their worktrees with `git worktree list`, and runs
// the tab's actions on them.
//
// Every action re-checks that the path it was handed is a worktree of one of
// the project's repositories, so the renderer can never point git at a folder
// of its own choosing.
//
// The commands run after creating or before removing a worktree come from the
// project's Worktrees settings only, never from a file in a repository:
// opening a repository runs nothing.
//
// Like projects.js this is a singleton initialised with init(ctx) so tests can
// hand it a fake db.
//
// Here are the settings and what is done to a worktree that exists. Its parts:
// worktree-repos.ts finds and describes them, worktree-create.ts makes one,
// worktree-command.ts runs the user's commands, worktree-state.ts holds what
// init() is handed.

import fs from 'fs';
import path from 'path';
import { findNestedRepos } from './repo-nested';
import { fieldsOf, isList, textOr } from '../common/unknown-values';
import { normalizeSettings } from './worktree-options';
import { deleteMergedBranch, listMerged, mergedNoMore } from './worktree-merged';
import type { MergedClaim } from './worktree-merged';
import { leaveEveryProject, moveInEveryProject, worktreeUses } from './worktree-folders';
import { hookEnv, hookFailure, runUserCommand } from './worktree-command';
import { isProjectFolder, repositoryName, requireProjectRepository, requireProjectWorktree } from './worktree-repos';
import { git, given, isDirectory, messageOf, requireProject, resolveUserPath, samePath, SETTINGS_PREFIX, settingsFor } from './worktree-state';
import type { RepositoryContext } from './worktree-types';

/** @public Known as this module's: the tests read them from here, by a path knip does not follow. */
export { DEFAULT_PATH_TEMPLATE, normalizeSettings } from './worktree-options';

const LOCK_REASON_MAX = 200;

export function getSettings(projectId: string) {
  requireProject(projectId);
  return { ok: true, settings: normalizeSettings(given.db.getSetting(SETTINGS_PREFIX + projectId)), defaults: normalizeSettings({}) };
}

export function setSettings(projectId: string, patch?: unknown) {
  requireProject(projectId);
  const current = normalizeSettings(given.db.getSetting(SETTINGS_PREFIX + projectId));
  const next = normalizeSettings({ ...current, ...fieldsOf(patch) });
  given.db.setSetting(SETTINGS_PREFIX + projectId, next);
  return { ok: true, settings: next };
}

// --- Remove ---

/**
 * Remove a worktree. Options: force (lose local changes), unlock (a locked one), deleteBranch / forceDeleteBranch.
 * A dirty worktree is refused with dirty: true before anything runs, so the caller can ask. The pre-remove
 * command runs next and a failure keeps the worktree.
 */
export interface RemoveWorktreeOptions {
  force?: boolean;
  unlock?: boolean;
  skipPreRemove?: boolean;
  deleteBranch?: boolean;
  forceDeleteBranch?: boolean;
  /** From "Remove merged", for a branch that git does not see as merged: it is checked again before anything goes. */
  merged?: MergedClaim;
}

/** The refusal of a locked worktree that is not to be unlocked; null for any other. */
function lockRefusal({ locked, lockReason }: RepositoryContext['worktree'], unlock: boolean | undefined) {
  if (!locked || unlock) return null;
  const why = lockReason ? `: ${lockReason}` : '';
  return { error: `The worktree is locked${why}`, locked: true };
}

const isDirty = async (dir: string): Promise<boolean> => !!(await git.status(dir).catch(() => null))?.dirty;

/** Runs the project's pre-remove command, when there is one to run: the refusal when it fails, which keeps the worktree. */
async function keptByHook(projectId: string, context: RepositoryContext, skip: boolean | undefined) {
  const command = settingsFor(projectId).preRemoveCmd;
  if (!command || skip) return null;
  const result = await runUserCommand(command, context.worktree.path, hookEnv(context, context.worktree));
  return result.ok ? null : { error: `${hookFailure('pre-remove', result)}: the worktree was kept`, hookFailed: true, output: result.output };
}

/**
 * Why the worktree stays, before anything of it goes: its changes, its branch no longer merged, or its pre-remove
 * command. Null when it can go.
 */
async function reasonToKeep(projectId: string, context: RepositoryContext, { exists, opts }: { exists: boolean; opts: RemoveWorktreeOptions }) {
  const { worktree, mainPath } = context;
  if (exists && !opts.force && (await isDirty(worktree.path))) return { error: 'The worktree has uncommitted changes', dirty: true };
  const claim = opts.deleteBranch && opts.merged;
  const kept = claim && (await mergedNoMore(mainPath, worktree, claim));
  if (kept) return { error: kept };
  return exists ? keptByHook(projectId, context, opts.skipPreRemove) : null;
}

/** Removes the worktree's folder and git's record of it: the refusal when git would not, with its lock put back. */
async function removeCheckout(context: RepositoryContext, { exists, force }: { exists: boolean; force: boolean }) {
  const { worktree, mainPath } = context;
  try {
    // Only this worktree: a prune would also drop the records of others whose
    // folder is missing for now (moved by hand, on a drive not mounted).
    if (exists) await git.worktreeRemove(mainPath, worktree.path, { force, prune: false });
    else await removeMissingRecord(context);
  } catch (err) {
    if (worktree.locked) await git.worktreeLock(mainPath, worktree.path, worktree.lockReason).catch(() => {});
    return { error: messageOf(err), dirty: git.isDirtyWorktreeError(err) };
  }
  return null;
}

/** Deletes the branch a removed worktree had, and says how that went. */
async function dropBranch(mainPath: string, branch: string, { claim, force }: { claim: MergedClaim | undefined; force: boolean }) {
  try {
    if (claim) await deleteMergedBranch(mainPath, branch, claim.head);
    else await git.deleteBranch(mainPath, branch, { force });
    return { branchDeleted: true };
  } catch (err) {
    return { branchError: messageOf(err), unmerged: git.isUnmergedBranchError(err) };
  }
}

export async function removeWorktree(projectId: string, worktreePath: unknown, opts: RemoveWorktreeOptions = {}) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const { worktree, mainPath } = context;
  const locked = lockRefusal(worktree, opts.unlock);
  if (locked) return locked;
  const exists = isDirectory(worktree.path);
  const kept = await reasonToKeep(projectId, context, { exists, opts });
  if (kept) return kept;
  if (worktree.locked) await git.worktreeUnlock(mainPath, worktree.path);
  const uses = worktreeUses(given.db, worktree.path);
  const stayed = await removeCheckout(context, { exists, force: !!opts.force });
  if (stayed) return stayed;
  given.log.info?.(`[worktrees] removed ${worktree.path}`);
  await leaveEveryProject(given.projects, uses);

  const result = { ok: true, branch: worktree.branch, branchDeleted: false, branchError: null as string | null, unmerged: false };
  if (opts.deleteBranch && worktree.branch) Object.assign(result, await dropBranch(mainPath, worktree.branch, { claim: opts.merged, force: !!opts.forceDeleteBranch }));
  return result;
}

/**
 * Drop git's record of one worktree whose folder is gone. Newer git does this with worktree remove; an older
 * one refuses, so the record's own folder under .git/worktrees (the one whose gitdir file points here) goes.
 */
async function removeMissingRecord(context: RepositoryContext): Promise<void> {
  const { mainPath, worktree, group } = context;
  try {
    await git.worktreeRemove(mainPath, worktree.path, { force: true, prune: false });
    return;
  } catch {
    // An older git refuses a folder that is gone: its record is removed by hand below.
  }
  const adminRoot = path.join(group.commonDir, 'worktrees');
  const expected = path.join(worktree.path, '.git');
  for (const name of fs.readdirSync(adminRoot)) {
    const admin = path.join(adminRoot, name);
    let gitdir: string;
    try {
      gitdir = fs.readFileSync(path.join(admin, 'gitdir'), 'utf8').trim();
    } catch {
      continue;
    }
    if (!samePath(path.resolve(admin, gitdir), expected)) continue;
    fs.rmSync(admin, { recursive: true, force: true });
    return;
  }
  throw new Error("Could not find git's record of that worktree");
}

/** Delete a branch no worktree has checked out (after "not fully merged"). */
export async function deleteBranch(projectId: string, repoPath: unknown, branch: unknown, { force = false }: { force?: boolean } = {}) {
  const context = await requireProjectRepository(projectId, repoPath);
  const name = typeof branch === 'string' ? branch.trim() : '';
  if (!name || !(await git.branchExists(context.mainPath, name))) return { error: `No local branch named ${name || '(empty)'}` };
  const holder = context.list.find((item) => item.branch === name);
  if (holder) return { error: `${name} is checked out in ${holder.path}` };
  try {
    await git.deleteBranch(context.mainPath, name, { force });
  } catch (err) {
    return { error: messageOf(err), unmerged: git.isUnmergedBranchError(err) };
  }
  return { ok: true };
}

/** The worktrees whose branch is merged into base (default: the repository's default branch): worktree-merged.ts. */
export async function mergedWorktrees(projectId: string, repoPath: unknown, base?: unknown) {
  return listMerged(await requireProjectRepository(projectId, repoPath), base);
}

// --- Maintenance ---

export async function lockWorktree(projectId: string, worktreePath: unknown, reason: unknown = '') {
  const context = await requireProjectWorktree(projectId, worktreePath);
  if (context.worktree.locked) return { ok: true };
  await git.worktreeLock(context.mainPath, context.worktree.path, textOr(reason).trim().slice(0, LOCK_REASON_MAX));
  return { ok: true };
}

export async function unlockWorktree(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  if (!context.worktree.locked) return { ok: true };
  await git.worktreeUnlock(context.mainPath, context.worktree.path);
  return { ok: true };
}

/** Move a worktree, carrying every project's row and cwds along. */
export async function moveWorktree(projectId: string, worktreePath: unknown, newPath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath);
  const { worktree, mainPath } = context;
  if (worktree.locked) return { error: 'Unlock the worktree before moving it', locked: true };
  if (!isDirectory(worktree.path)) return { error: 'The worktree folder is missing: repair or prune it instead' };
  const target = resolveUserPath(newPath, path.dirname(worktree.path));
  if (!target) return { error: 'Choose where to move the worktree' };
  if (samePath(target, worktree.path)) return { ok: true, path: worktree.path };
  if (fs.existsSync(target)) return { error: `${target} already exists` };
  const uses = worktreeUses(given.db, worktree.path);
  try {
    fs.mkdirSync(path.dirname(target), { recursive: true });
    await git.worktreeMove(mainPath, worktree.path, target);
  } catch (err) {
    return { error: messageOf(err) };
  }
  given.log.info?.(`[worktrees] moved ${worktree.path} to ${target}`);
  await moveInEveryProject(given.projects, uses, target);
  return { ok: true, path: target };
}

/** True when dir is a worktree of commonDir that git lost track of (moved by hand). */
function pointsAtRepository(dir: string, commonDir: string): boolean {
  try {
    // nosemgrep: ajinabraham.njsscan.dos.regex_dos.regex_dos -- anchored at the start of a line, in a worktree's own .git file, which is one line
    const text = fs.readFileSync(path.join(dir, '.git'), 'utf8');
    const gitdir = /^gitdir:\s*(.+)/m.exec(text)?.[1];
    if (!gitdir) return false;
    const admin = path.resolve(dir, gitdir);
    return samePath(path.dirname(path.dirname(admin)), commonDir) && path.basename(path.dirname(admin)) === 'worktrees';
  } catch {
    return false;
  }
}

/**
 * Repair worktree links. With no paths, every worktree of the repository;
 * otherwise each path must be one of its worktrees, or a folder whose .git
 * file still points into this repository (a worktree moved by hand).
 */
export async function repairWorktrees(projectId: string, repoPath: unknown, paths: unknown = []) {
  const context = await requireProjectRepository(projectId, repoPath);
  const wanted: string[] = isList(paths) ? paths.filter((p): p is string => typeof p === 'string' && !!p) : [];
  for (const candidate of wanted) {
    const known = context.list.some((item) => samePath(item.path, candidate));
    if (!known && !pointsAtRepository(candidate, context.group.commonDir)) {
      return { error: `${candidate} is not a worktree of ${repositoryName(context.mainPath)}` };
    }
  }
  const output = await git.worktreeRepair(
    context.mainPath,
    wanted.map((p) => path.resolve(p)),
  );
  return { ok: true, output };
}

/**
 * What a prune would drop: the worktrees git marks prunable, and the
 * project's worktree folders of this repository whose folder is gone.
 */
export async function prunePreview(projectId: string, repoPath: unknown) {
  const context = await requireProjectRepository(projectId, repoPath);
  const worktrees = context.list.filter((item) => item.prunable).map((item) => ({ path: item.path, branch: item.branch, reason: item.prunableReason }));
  const repoPaths = context.list.map((item) => item.path);
  const staleFolders = context.folders.filter((f) => f.mode === 'worktree' && !isDirectory(f.path) && repoPaths.some((p) => samePath(p, f.sourcePath || '') || samePath(p, f.path))).map((f) => ({ path: f.path, branch: f.branch || '' }));
  return { ok: true, worktrees, staleFolders };
}

export async function pruneWorktrees(projectId: string, repoPath: unknown, { detachStale = false }: { detachStale?: boolean } = {}) {
  const preview = await prunePreview(projectId, repoPath);
  const context = await requireProjectRepository(projectId, repoPath);
  const pruned = await git.worktreePrune(context.mainPath);
  let detached = 0;
  if (detachStale) {
    for (const folder of preview.staleFolders) {
      const result = await given.projects.detachFolder(projectId, folder.path);
      if (!result.error) detached += 1;
    }
  }
  return { ok: true, pruned: pruned.length, detached };
}

// --- The project's folders ---

/** Attach a worktree to the project: the main one as it is, any other as a worktree folder. */
export async function attachToProject(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath, { allowMain: true });
  if (context.folder) return { ok: true, alreadyAttached: true };
  if (isProjectFolder(context.project, context.worktree.path)) return { error: 'The project folder is part of the project already' };
  if (context.worktree.isMain) return given.projects.attachFolder(projectId, { path: context.worktree.path, mode: 'in-place' });
  return given.projects.registerWorktreeFolder(projectId, {
    path: context.worktree.path,
    sourcePath: context.mainPath,
    branch: context.worktree.branch,
  });
}

/** Detach a worktree from the project. The folder and the git worktree stay. */
export async function detachFromProject(projectId: string, worktreePath: unknown) {
  const context = await requireProjectWorktree(projectId, worktreePath, { allowMain: true });
  if (!context.folder) return { ok: true };
  return given.projects.detachFolder(projectId, context.folder.path);
}

// --- What a worktree holds that is nowhere else (read-only) ---

// Files a list shows at most; a folder of thousands of untracked files says how many there are.
const CHANGES_LIST_LIMIT = 2000;

/**
 * A worktree's uncommitted files and the commits no remote has, to look at
 * before removing it. Any worktree of the project's repositories, the main
 * one too, attached or not.
 */
export async function worktreeChanges(projectId: string, worktreePath: unknown) {
  const { worktree, list } = await requireProjectRepository(projectId, worktreePath);
  if (worktree.bare) throw new Error('A bare repository has no files checked out');
  if (!isDirectory(worktree.path)) throw new Error('The worktree folder is gone');
  const main = list[0];
  // With no remote at all, "unpushed" means not in the main worktree's branch.
  const fallbackBase = !worktree.isMain && main?.branch && main.branch !== worktree.branch ? main.branch : '';
  const [snap, unpushed] = await Promise.all([git.snapshot(worktree.path, { commitLimit: 1 }), git.unpushedCommits(worktree.path, { fallbackBase })]);
  if (!snap.git) throw new Error('That folder is not a git checkout');
  const changes = snap.changes;
  return {
    ok: true,
    path: worktree.path,
    isMain: !!worktree.isMain,
    branch: snap.branch,
    detached: snap.detached,
    head: snap.head,
    locked: worktree.locked,
    operation: snap.operation,
    ahead: snap.ahead,
    behind: snap.behind,
    changes: changes.slice(0, CHANGES_LIST_LIMIT),
    changesTotal: changes.length,
    stats: snap.stats,
    lastCommit: snap.commits[0] || null,
    unpushed,
  };
}

/** The diff of one uncommitted file of a worktree, against HEAD. */
export async function worktreeFileDiff(projectId: string, worktreePath: unknown, filePath: unknown) {
  const { worktree } = await requireProjectRepository(projectId, worktreePath);
  if (worktree.bare || !isDirectory(worktree.path)) throw new Error('The worktree folder is gone');
  return { ok: true, ...(await git.fileDiff(worktree.path, textOr(filePath))) };
}

export { runPostCreate, hookFailure, runUserCommand } from './worktree-command';
export { copyMatchingFiles } from './worktree-copy';
export { createWorktree, listRepoBranches, suggestPathFor, suggestWorktreePath } from './worktree-create';
/** @public The tests read these from here, by a path knip does not follow. */
export { refFolderName, renderPathTemplate } from './worktree-create';
export { createdAt, lastModifiedAt, listProjectWorktrees, mapLimit, requireProjectRepository, worktreeKind } from './worktree-repos';
/** @public The tests read these from here, by a path knip does not follow. */
export { requireProjectWorktree } from './worktree-repos';
export { init, resolveUserPath } from './worktree-state';
export type { CreateWorktreeSpec, GitWorktree, WorktreeInitContext } from './worktree-types';
/** @public The tests read these from here, by a path knip does not follow. */
export { findNestedRepos };
