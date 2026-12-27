// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A worktree can be attached to more than one project, and a project's default or track folder can point inside it.
// When it is removed or moved from the Worktrees tab, every one of them follows, not only the project of the tab.
import path from 'path';
import { isInside, realOrResolved } from './real-path';

/** What this module reads of the database. */
export interface FolderDb {
  listProjects(): { id: string; defaultCwd?: string | null }[];
  listProjectFolders(projectId: string): { path: string }[];
  listTracks(projectId: string): { cwd?: string | null }[];
}

interface FolderProjects {
  detachFolder(projectId: string, folderPath: string): Promise<unknown>;
  moveFolderPath(projectId: string, fromPath: string, toPath: string): Promise<unknown>;
}

export interface WorktreeUse {
  projectId: string;
  /** The path as that project stored it, which may go through a symlink to the worktree. */
  path: string;
  /** Where it is below the worktree, '' for the worktree itself. */
  within: string;
}

/** The part of `cwd` that is the worktree, by the name it was saved under; `cwd` itself for a link into the middle of it. */
function storedRoot(cwd: string, target: string): string {
  let current = path.resolve(cwd);
  while (realOrResolved(current) !== target && path.dirname(current) !== current) current = path.dirname(current);
  return realOrResolved(current) === target ? current : path.resolve(cwd);
}

/**
 * The projects that have the worktree attached, or start something inside it.
 * Ask before removing or moving it: afterwards a symlink to it leads nowhere.
 */
export function worktreeUses(db: FolderDb, worktreePath: string): WorktreeUse[] {
  const target = realOrResolved(worktreePath);
  const inside = (cwd: string | null | undefined): cwd is string => !!cwd && isInside(realOrResolved(cwd), target);
  return db.listProjects().flatMap(({ id, defaultCwd }) => {
    const folders = db
      .listProjectFolders(id)
      .map((f) => f.path)
      .filter((folder) => realOrResolved(folder) === target);
    const cwds = [defaultCwd, ...db.listTracks(id).map((track) => track.cwd)].filter(inside);
    const paths = new Set([...folders, ...cwds.map((cwd) => storedRoot(cwd, target))]);
    return [...paths].map((stored) => ({ projectId: id, path: stored, within: path.relative(target, realOrResolved(stored)) }));
  });
}

/** The worktree is gone: each project drops its row and the folders that pointed into it. */
export async function leaveEveryProject(projects: FolderProjects, uses: readonly WorktreeUse[]): Promise<void> {
  for (const use of uses) await projects.detachFolder(use.projectId, use.path);
}

/** The worktree moved: each project's row and folders move with it. */
export async function moveInEveryProject(projects: FolderProjects, uses: readonly WorktreeUse[], to: string): Promise<void> {
  for (const use of uses) await projects.moveFolderPath(use.projectId, use.path, path.join(to, use.within));
}
