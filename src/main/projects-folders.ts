// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folders attached to a project (projects.ts): in place, or as a worktree on the project's branch.

import fs from 'fs';
import path from 'path';
import { isInside, realOrResolved } from './real-path';
import { REPOS_DIR } from './project-layout';
import { fieldsOf, isList, messageOf as errMessage } from '../common/unknown-values';
import { git, state } from './projects-state';
import { BRANCH_NAME_RE, isDirectory, shown } from './projects-fs';
import { hookWarning } from './git-common';
import { folderChanged } from './projects-events';
import { syncProjectBrief } from './projects-brief';
import { copyEnvFiles } from './projects-env-copy';
import { loadProjectNode } from './projects-nodes';
import type { ProjectFolderRow, ProjectRow } from './projects-types';

const FOLDER_MODES = new Set(['in-place', 'worktree']);

interface FolderSpec {
  path?: unknown;
  mode?: string | null;
  branch?: unknown;
  copyEnv?: unknown;
  [key: string]: unknown;
}

/** A folder asked for, checked. */
export interface NewFolder {
  error?: undefined;
  path: string;
  mode: string;
  branch: string;
  copyEnv: string[];
}

type NormalizedFolder = { error: string; path?: undefined; mode?: undefined; branch?: undefined; copyEnv?: undefined } | NewFolder;

/** Only a worktree needs .env copied; an in-place folder already has its own. */
function envNames(mode: string, copyEnv: unknown): string[] {
  return mode === 'worktree' && isList(copyEnv) ? copyEnv.filter((name): name is string => typeof name === 'string') : [];
}

const trimmed = (value: unknown): string => (typeof value === 'string' ? value.trim() : '');

export function normalizeFolderSpec(given: unknown): NormalizedFolder {
  if (!given || typeof given !== 'object') return { error: 'Folder must be an object' };
  const spec = fieldsOf(given);
  const folderPath = trimmed(spec['path']);
  if (!folderPath || !path.isAbsolute(folderPath)) return { error: 'Folder path must be absolute' };
  if (!isDirectory(folderPath)) return { error: `Not a directory: ${folderPath}` };
  const mode: unknown = spec['mode'] || 'in-place';
  if (typeof mode !== 'string' || !FOLDER_MODES.has(mode)) return { error: `Unknown folder mode: ${shown(mode)}` };
  return { path: path.resolve(folderPath), mode, branch: trimmed(spec['branch']), copyEnv: envNames(mode, spec['copyEnv']) };
}

/** Where a folder attached now goes: after the others. */
const nextSortOrder = (folders: ProjectFolderRow[]): number => folders.reduce((max, f) => Math.max(max, f.sortOrder || 0), -1) + 1;

/** The branch a project's worktrees use: one shared name, or per folder. */
function worktreeBranchFor(project: ProjectRow, requested: unknown): string {
  const shared: unknown = project.sharedBranch;
  if (shared === undefined || shared) return project.branchName || project.slug;
  return typeof requested === 'string' && requested.trim() ? requested.trim() : project.slug;
}

interface WorktreeSpec {
  path: string;
  branch?: unknown;
  copyEnv?: unknown;
  dirName?: string;
}

/** The repository asked for as a worktree and its branch, or why not. */
async function worktreeSource(project: ProjectRow, spec: WorktreeSpec): Promise<{ source: string; branch: string; error?: undefined } | { error: string }> {
  const source = path.resolve(spec.path.trim());
  if (!isDirectory(source)) return { error: `Not a directory: ${source}` };
  let top: string;
  try {
    top = await git.repoRoot(source);
  } catch {
    return { error: `${source} is not inside a git repository` };
  }
  if (realOrResolved(top) !== realOrResolved(source)) {
    return { error: `${source} is not the root of a git repository (${top} is)` };
  }
  const branch = worktreeBranchFor(project, spec.branch);
  if (!BRANCH_NAME_RE.test(branch)) return { error: `Invalid branch name: ${branch}` };
  return { source, branch };
}

/** Why the checkout cannot go to `target`, or null. */
function targetProblem(existing: ProjectFolderRow[], source: string, target: string): string | null {
  if (existing.some((f) => f.sourcePath === source)) return 'That repository is already attached on a branch';
  if (fs.existsSync(target)) return `${target} already exists`;
  return existing.some((f) => f.path === target) ? 'That folder is already attached' : null;
}

async function addWorktree(project: ProjectRow, source: string, target: string, branch: string): Promise<{ error: string } | { warning: string }> {
  try {
    fs.mkdirSync(path.join(project.root, REPOS_DIR), { recursive: true });
    const hook = await git.worktreeAdd(source, target, branch);
    return { warning: hook ? hookWarning(hook) : '' };
  } catch (err) {
    return { error: `git worktree add failed: ${errMessage(err)}` };
  }
}

/**
 * The checkout has tracked files only. Bring the .env files the user picked
 * across so a session in the worktree can run the app. Never fatal: the
 * worktree is attached either way. Returns what was copied.
 */
function bringEnvFiles(source: string, target: string, names: unknown): string[] {
  const { copied } = copyEnvFiles(source, target, names);
  if (copied.length) state.log.info?.(`[projects] copied ${copied.join(', ')} into ${target}`);
  return copied;
}

/**
 * Check a repository out under <project>/repos/<name> (its folder's name, or
 * spec.dirName) on the project's branch and attach that checkout. Git creates
 * the branch and worktree registration; Axiboard writes no instruction files
 * or ignore rules in the repository.
 */
/** What attachWorktree answers: what only the other answer holds is never there. */
type WorktreeResult =
  | { error: string; ok?: never; project?: never; folder?: never; copiedEnv?: never; warning?: never }
  | {
      ok: boolean;
      project: ReturnType<typeof loadProjectNode>;
      folder: { path: string; mode: string; sourcePath: string; branch: string };
      copiedEnv: string[];
      /** What a `post-checkout` hook that failed said: the worktree is made all the same. */
      warning?: string;
      error?: never;
    };

export async function attachWorktree(project: ProjectRow, spec: WorktreeSpec, { notify = true } = {}): Promise<WorktreeResult> {
  const asked = await worktreeSource(project, spec);
  if (asked.error !== undefined) return { error: asked.error };
  const { source, branch } = asked;
  const existing = state.db.listProjectFolders(project.id);
  const target = path.join(project.root, REPOS_DIR, spec.dirName || path.basename(source));
  const problem = targetProblem(existing, source, target);
  if (problem) return { error: problem };
  const made = await addWorktree(project, source, target, branch);
  if ('error' in made) return made;

  const copiedEnv = bringEnvFiles(source, target, spec.copyEnv);

  state.db.upsertProjectFolder({ projectId: project.id, path: target, mode: 'worktree', sourcePath: source, branch, sortOrder: nextSortOrder(existing) });
  state.db.updateProject(project.id, { modified: new Date().toISOString() });
  await syncProjectBrief(project.id);
  state.log.info?.(`[projects] worktree ${target} on ${branch} from ${source}`);
  folderChanged(project.id, { path: target, mode: 'worktree', sourcePath: source, branch }, 'attached');
  if (notify) state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(project.id), folder: { path: target, mode: 'worktree', sourcePath: source, branch }, copiedEnv, ...(made.warning && { warning: made.warning }) };
}

export async function attachFolder(id: string, spec: FolderSpec | null | undefined) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const normalized = normalizeFolderSpec(spec);
  if (normalized.error !== undefined) return { error: normalized.error };
  if (normalized.mode === 'worktree') return attachWorktree(row, normalized);
  const existing = state.db.listProjectFolders(id);
  if (existing.some((f) => f.path === normalized.path)) return { ok: true, project: loadProjectNode(id) };
  state.db.upsertProjectFolder({ projectId: id, path: normalized.path, mode: 'in-place', sortOrder: nextSortOrder(existing) });
  state.db.updateProject(id, { modified: new Date().toISOString() });
  await syncProjectBrief(id);
  folderChanged(id, { path: normalized.path, mode: 'in-place' }, 'attached');
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id) };
}

/** A default or track cwd that pointed into a detached folder falls back to the project folder. */
function forgetCwds(row: ProjectRow, folderPath: string): void {
  if (row.defaultCwd && isInside(realOrResolved(row.defaultCwd), realOrResolved(folderPath))) {
    state.db.updateProject(row.id, { defaultCwd: null });
  }
  for (const track of state.db.listTracks(row.id)) {
    if (track.cwd && isInside(realOrResolved(track.cwd), realOrResolved(folderPath))) state.db.updateTrack(track.id, { cwd: null });
  }
}

/**
 * Detach a folder. For a worktree folder, removeWorktree also deletes the
 * checkout (never the branch); a dirty checkout is refused with dirty: true
 * unless force is set, so the caller can ask before losing changes.
 */
export async function detachFolder(id: string, folderPath: string, opts: { removeWorktree?: boolean; force?: boolean } = {}) {
  const row = state.db.getProject(id);
  if (!row) return { error: 'Project not found' };
  const folder = state.db.listProjectFolders(id).find((f) => f.path === folderPath) || null;
  let worktreeRemoved = false;
  if (folder?.mode === 'worktree' && opts.removeWorktree && fs.existsSync(folder.path)) {
    try {
      await git.worktreeRemove(folder.sourcePath, folder.path, { force: !!opts.force });
      worktreeRemoved = true;
    } catch (err) {
      return { error: `Could not remove the worktree: ${errMessage(err)}`, dirty: git.isDirtyWorktreeError(err) };
    }
  }
  state.db.deleteProjectFolder(id, folderPath);
  // Not left in a place the project no longer works in.
  forgetCwds(row, folderPath);
  state.db.updateProject(id, { modified: new Date().toISOString() });
  await syncProjectBrief(id);
  if (folder) folderChanged(id, folder, 'detached');
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(id), worktreeRemoved };
}

/** Source repository of a project worktree folder, for task inheritance. */
export function worktreeParentFor(folderPath: string | null | undefined): string | null {
  if (!folderPath) return null;
  const folder = state.db.listAllProjectFolders().find((f) => f.mode === 'worktree' && f.path === folderPath);
  return folder?.sourcePath || null;
}

/** A folder named by a caller, or '' when it is not text. */
const resolved = (value: unknown): string => (typeof value === 'string' ? path.resolve(value) : '');

/**
 * Attach a worktree that already exists (made in the Worktrees tab, by Claude,
 * or by hand) as a worktree folder of the project. Git is not run: the
 * caller has checked that folderPath is a worktree of sourcePath.
 */
export async function registerWorktreeFolder(projectId: string, { path: folderPath, sourcePath, branch }: { path?: unknown; sourcePath?: unknown; branch?: unknown } = {}) {
  const row = state.db.getProject(projectId);
  if (!row) return { error: 'Project not found' };
  const target = resolved(folderPath);
  const source = resolved(sourcePath);
  if (!target || !isDirectory(target)) return { error: `Not a directory: ${shown(folderPath)}` };
  if (!source || !isDirectory(source)) return { error: `Not a directory: ${shown(sourcePath)}` };
  const existing = state.db.listProjectFolders(projectId);
  if (existing.some((f) => realOrResolved(f.path) === realOrResolved(target))) return { error: 'That folder is already attached' };
  const folder = { path: target, mode: 'worktree', sourcePath: source, branch: typeof branch === 'string' ? branch : '' };
  state.db.upsertProjectFolder({ projectId, ...folder, sortOrder: nextSortOrder(existing) });
  state.db.updateProject(projectId, { modified: new Date().toISOString() });
  await syncProjectBrief(projectId);
  folderChanged(projectId, folder, 'attached');
  state.notifyRendererProjectsChanged();
  return { ok: true, project: loadProjectNode(projectId), folder };
}

/** The new place of a folder that was inside one moved from `from` to `to`, or null when it was not. */
function movedInside(cwd: string | null | undefined, from: string, to: string): string | null {
  if (!cwd) return null;
  const at = path.resolve(cwd);
  if (at !== from && !isInside(at, from)) return null;
  return path.join(to, path.relative(from, at));
}

function moveCwds(row: ProjectRow, from: string, to: string): void {
  const defaultCwd = movedInside(row.defaultCwd, from, to);
  if (defaultCwd) state.db.updateProject(row.id, { defaultCwd });
  for (const track of state.db.listTracks(row.id)) {
    const cwd = movedInside(track.cwd, from, to);
    if (cwd) state.db.updateTrack(track.id, { cwd });
  }
}

/**
 * A folder of the project moved on disk (git worktree move): carry its row,
 * and the default and track cwds that pointed inside it, to the new path.
 * Sessions keep the cwd they ran in; only what starts new sessions moves.
 */
export async function moveFolderPath(projectId: string, fromPath: unknown, toPath: unknown) {
  const row = state.db.getProject(projectId);
  if (!row) return { error: 'Project not found' };
  const from = path.resolve(shown(fromPath || ''));
  const to = path.resolve(shown(toPath || ''));
  const folder = state.db.listProjectFolders(projectId).find((f) => path.resolve(f.path) === from);
  if (folder) {
    state.db.deleteProjectFolder(projectId, folder.path);
    state.db.upsertProjectFolder({ ...folder, projectId, path: to });
  }
  moveCwds(row, from, to);
  state.db.updateProject(projectId, { modified: new Date().toISOString() });
  if (folder) {
    await syncProjectBrief(projectId);
    folderChanged(projectId, folder, 'detached');
    folderChanged(projectId, { ...folder, path: to }, 'attached');
  }
  state.notifyRendererProjectsChanged();
  return { ok: true, moved: !!folder, project: loadProjectNode(projectId) };
}
