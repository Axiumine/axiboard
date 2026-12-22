// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A worktree can be attached to more than one project, and a project's default or track folder can point inside it.
// When it is removed or moved from the Worktrees tab, every one of them follows, not only the project of the tab.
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

interface Use {
  projectId: string;
  /** The folder as that project stored it, or as git names it where only a cwd points there. */
  path: string;
}

/** The projects that have the worktree attached, or start something inside it. */
function usesOf(db: FolderDb, worktreePath: string): Use[] {
  const target = realOrResolved(worktreePath);
  const inside = (cwd: string | null | undefined): boolean => !!cwd && isInside(realOrResolved(cwd), target);
  return db.listProjects().flatMap(({ id, defaultCwd }) => {
    const folder = db.listProjectFolders(id).find(f => realOrResolved(f.path) === target);
    const used = !!folder || inside(defaultCwd) || db.listTracks(id).some(track => inside(track.cwd));
    return used ? [{ projectId: id, path: folder?.path ?? worktreePath }] : [];
  });
}

/** The worktree is gone: each project drops its row and the folders that pointed into it. */
export async function leaveEveryProject(db: FolderDb, projects: FolderProjects, worktreePath: string): Promise<void> {
  for (const use of usesOf(db, worktreePath)) await projects.detachFolder(use.projectId, use.path);
}

/** The worktree moved: each project's row and folders move with it. */
export async function moveInEveryProject(db: FolderDb, projects: FolderProjects, from: string, to: string): Promise<void> {
  for (const use of usesOf(db, from)) await projects.moveFolderPath(use.projectId, use.path, to);
}
