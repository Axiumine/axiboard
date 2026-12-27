// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories of a project and their worktrees: found, described, and the check every action goes through.

import fs from 'fs';
import os from 'os';
import path from 'path';
import { present } from '../common/present';
import { findNestedRepos, hasGitEntry } from './repo-nested';
import { git, given, isDirectory, messageOf, requireProject, samePath, settingsFor } from './worktree-state';
import type { GitCommit, GitWorktree, ProjectFolder, ProjectRow, RepoCandidate, RepoGroup, RepositoryContext } from './worktree-types';

/** What the project folder's own repository is called, as in the other Git views. */
const PROJECT_REPO_NAME = 'project';

// Changed files looked at for a worktree's last modification; past these, the rest are left out.
const MODIFIED_STAT_LIMIT = 500;
const STATUS_CONCURRENCY = 6;

// --- Finding the project's repositories ---

/** Whether the project folder is a Git repository of its own (a .git entry there, as projects.js reads it). */
function projectRootIsRepo(project: ProjectRow): boolean {
  return typeof project.root === 'string' && path.isAbsolute(project.root) && hasGitEntry(project.root);
}

/** Whether a worktree is the project folder, while that is a repository of its own. */
export function isProjectFolder(project: ProjectRow, worktreePath: string): boolean {
  return projectRootIsRepo(project) && samePath(worktreePath, project.root);
}

/**
 * The folders the project's repositories are looked for in: the attached
 * ones, and the project folder first when it is a repository of its own (and
 * not attached as well). The project folder is not searched for repositories
 * inside it: those are the attached folders under repos/.
 */
function discoveryFolders(project: ProjectRow, folders: ProjectFolder[]): ProjectFolder[] {
  if (!projectRootIsRepo(project) || folders.some((f) => samePath(f.path, project.root))) return folders;
  return [{ path: project.root, mode: 'in-place' }, ...folders];
}

/** The repositories the folders are, sit in or hold, each with the .git directory it shares. */
async function candidatesIn(folders: ProjectFolder[]): Promise<RepoCandidate[]> {
  const candidates: RepoCandidate[] = [];
  for (const folder of folders) {
    if (!isDirectory(folder.path)) continue;
    if (await git.isGitRepo(folder.path)) candidates.push({ dir: folder.path, folder: folder.path, nested: false });
    else for (const dir of findNestedRepos(folder.path)) candidates.push({ dir, folder: folder.path, nested: true });
  }
  await Promise.all(
    candidates.map(async (candidate) => {
      try {
        candidate.commonDir = given.projects.realOrResolved(await git.gitCommonDir(candidate.dir));
      } catch {
        candidate.commonDir = null;
      }
    }),
  );
  return candidates;
}

function addToGroup(groups: Map<string, RepoGroup>, candidate: RepoCandidate, commonDir: string): void {
  let group = groups.get(commonDir);
  if (!group) {
    group = { commonDir, dirs: [], attachedFolders: [], nested: true };
    groups.set(commonDir, group);
  }
  group.dirs.push(candidate.dir);
  if (!group.attachedFolders.includes(candidate.folder)) group.attachedFolders.push(candidate.folder);
  if (!candidate.nested) group.nested = false;
}

async function discoverRepos(folders: ProjectFolder[]): Promise<RepoGroup[]> {
  const groups = new Map<string, RepoGroup>();
  for (const candidate of await candidatesIn(folders)) {
    if (candidate.commonDir) addToGroup(groups, candidate, candidate.commonDir);
  }
  return [...groups.values()];
}

/** What made a worktree, from where it sits. */
export function worktreeKind(worktree: GitWorktree, mainPath: string, project: ProjectRow, folder?: ProjectFolder | null): string {
  if (worktree.isMain) return 'main';
  const real = given.projects.realOrResolved(worktree.path);
  const inside = (dir: string) => given.projects.isInside(real, given.projects.realOrResolved(dir));
  if (folder?.mode === 'worktree' || inside(path.join(project.root, 'repos'))) return 'axiboard';
  if (/[\\/]\.claude[\\/]worktrees[\\/]/.test(real)) return 'claude';
  if (inside(path.join(given.codexHome(), 'worktrees'))) return 'codex';
  if (inside(mainPath.replace(/\.git$/i, '') + '.worktrees') || /[\\/]\.(worktrees|repos)[\\/]/.test(real)) return 'classic';
  return 'other';
}

export async function mapLimit<T, R>(items: T[], limit: number, fn: (item: T, index: number) => Promise<R>): Promise<R[]> {
  const results = new Array<R>(items.length);
  // One iterator for all the workers: each takes the next item.
  const queue = items.entries();
  async function worker() {
    for (const [index, item] of queue) results[index] = await fn(item, index);
  }
  await Promise.all(Array.from({ length: Math.min(limit, items.length) }, worker));
  return results;
}

/** The folder created first in a worktree: its .git entry (a Mercurial share's .hg). */
export function createdAt(worktreePath: string, meta = '.git'): number | null {
  try {
    const stat = fs.lstatSync(path.join(worktreePath, meta));
    return stat.birthtimeMs || stat.ctimeMs || null;
  } catch {
    return null;
  }
}

/**
 * When a worktree was last worked on: the latest of its last commit, a file
 * changed since (from git status), and its creation. A deleted file leaves no
 * time to read and is not counted.
 */
export function lastModifiedAt(worktreePath: string, changed: string[] | undefined, last: { time: number } | null, created: number | null): number | null {
  let latest = Math.max(last?.time || 0, created || 0);
  for (const relative of (changed || []).slice(0, MODIFIED_STAT_LIMIT)) {
    try {
      latest = Math.max(latest, fs.lstatSync(path.join(worktreePath, relative)).mtimeMs);
    } catch {
      /* gone, or not to be read: not counted */
    }
  }
  return latest || null;
}

async function describeWorktree(project: ProjectRow, folders: ProjectFolder[], mainPath: string, worktree: GitWorktree) {
  const exists = isDirectory(worktree.path);
  const folder = folders.find((f) => samePath(f.path, worktree.path)) || null;
  const info = {
    ...worktree,
    exists,
    kind: worktreeKind(worktree, mainPath, project, folder),
    attached: !!folder,
    // The project folder itself (a repository of its own): never attached,
    // detached, moved or removed from here.
    projectFolder: isProjectFolder(project, worktree.path),
    attachedMode: folder?.mode || null,
    // The path as the project stored it, which can differ from git's real path
    // (a symlink, /var vs /private/var); the renderer matches folders and
    // session cwds against both.
    attachedPath: folder && folder.path !== worktree.path ? folder.path : null,
    dirty: null as boolean | null,
    ahead: null as number | null,
    behind: null as number | null,
    lastCommit: null as GitCommit | null,
    created: null as number | null,
    modified: null as number | null,
  };
  if (!exists || worktree.bare) return info;
  const [status, last] = await Promise.all([git.status(worktree.path, { withPaths: true }).catch(() => null), git.lastCommit(worktree.path)]);
  if (status) {
    info.dirty = status.dirty;
    info.ahead = status.ahead;
    info.behind = status.behind;
  }
  info.lastCommit = last;
  info.created = createdAt(worktree.path);
  info.modified = lastModifiedAt(worktree.path, status?.changed, last, info.created);
  return info;
}

/** The name a repository goes by: its main checkout's folder, without .git for a bare one. */
export function repositoryName(mainPath: string): string {
  return path.basename(mainPath).replace(/\.git$/i, '') || mainPath;
}

/** The first folder a repository was found in: a group has at least one. */
const firstDir = (group: RepoGroup): string => present(group.dirs[0], 'repository folder');

/** The main worktree, which git lists first. */
export const mainOf = (list: GitWorktree[]): GitWorktree => present(list[0], 'main worktree');

async function describeRepository(project: ProjectRow, folders: ProjectFolder[], group: RepoGroup) {
  let list: GitWorktree[];
  try {
    list = await git.worktreeList(firstDir(group));
  } catch (err) {
    return {
      id: group.commonDir,
      commonDir: group.commonDir,
      name: repositoryName(path.dirname(group.commonDir)),
      mainPath: firstDir(group),
      bare: false,
      nested: group.nested,
      attachedFolders: group.attachedFolders,
      error: messageOf(err),
      worktrees: [] as Awaited<ReturnType<typeof describeWorktree>>[],
    };
  }
  const main = mainOf(list);
  const mainPath = main.path;
  const worktrees = await mapLimit(list, STATUS_CONCURRENCY, (item) => describeWorktree(project, folders, mainPath, item));
  // The project folder's own repository goes by "project", as in the other Git views.
  const isProject = isProjectFolder(project, mainPath);
  return {
    id: group.commonDir,
    commonDir: group.commonDir,
    name: isProject ? PROJECT_REPO_NAME : repositoryName(mainPath),
    ...(isProject ? { project: true } : {}),
    mainPath,
    bare: main.bare,
    nested: group.nested,
    attachedFolders: group.attachedFolders,
    worktrees,
  };
}

/** Every repository of the project with its worktrees and their state. */
export async function listProjectWorktrees(projectId: string) {
  const project = requireProject(projectId);
  const folders = given.db.listProjectFolders(projectId);
  const groups = await discoverRepos(discoveryFolders(project, folders));
  const repositories = await Promise.all(groups.map((group) => describeRepository(project, folders, group)));
  // The project folder's repository first, the others by name.
  const rank = (repo: object) => ('project' in repo && repo.project ? 0 : 1);
  repositories.sort((a, b) => rank(a) - rank(b) || a.name.localeCompare(b.name) || a.mainPath.localeCompare(b.mainPath));
  return { ok: true, repositories, settings: settingsFor(projectId), homeDir: os.homedir() };
}

// --- The boundary every action goes through ---

/**
 * The project's repository that path is a worktree of (any of its worktrees
 * names it). Throws when the path belongs to no repository of the project.
 */
export async function requireProjectRepository(projectId: string, somePath: unknown): Promise<RepositoryContext> {
  const project = requireProject(projectId);
  const target = typeof somePath === 'string' && somePath ? path.resolve(somePath) : '';
  if (!target) throw new Error('A worktree path is required');
  const folders = given.db.listProjectFolders(projectId);
  for (const group of await discoverRepos(discoveryFolders(project, folders))) {
    let list: GitWorktree[];
    try {
      list = await git.worktreeList(firstDir(group));
    } catch {
      continue;
    }
    const worktree = list.find((item) => samePath(item.path, target));
    if (worktree) return { project, folders, group, list, mainPath: mainOf(list).path, worktree };
  }
  throw new Error("That folder is not a worktree of this project's repositories");
}

/** Like requireProjectRepository, also refusing the main worktree unless allowMain. */
export async function requireProjectWorktree(projectId: string, worktreePath: unknown, { allowMain = false }: { allowMain?: boolean } = {}): Promise<RepositoryContext & { folder: ProjectFolder | null }> {
  const context = await requireProjectRepository(projectId, worktreePath);
  if (context.worktree.isMain && !allowMain) throw new Error('The main worktree cannot be changed here');
  if (!allowMain && isProjectFolder(context.project, context.worktree.path)) throw new Error('The project folder cannot be changed here');
  const folder = context.folders.find((f) => samePath(f.path, context.worktree.path)) || null;
  return { ...context, folder };
}
