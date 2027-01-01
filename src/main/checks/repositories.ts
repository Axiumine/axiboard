// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which repositories the work of a session may be in. A session started in the folder of its project works in the
// repositories attached to it, so the checks and the reviews look there too. Told from the folders alone, with no git.
import { existsSync } from 'node:fs';
import path from 'node:path';
import type { DbModule } from '../main-types';

/** The top of the repository or worktree that holds `folder`; null when none does. */
export function repositoryRootOf(folder: string): string | null {
  let at = folder;
  while (!existsSync(path.join(at, '.git'))) {
    const above = path.dirname(at);
    if (above === at) return null;
    at = above;
  }
  return at;
}

export interface ProjectFolders {
  root: string;
  attached: readonly string[];
}

export function repositoriesOf(folder: string, project: ProjectFolders | null, rootOf: (folder: string) => string | null = repositoryRootOf): string[] {
  const own = rootOf(folder);
  const isProjectFolder = own === null || folder === project?.root;
  const others = isProjectFolder ? (project?.attached ?? []).map(rootOf) : [];
  return [...new Set([own, ...others].flatMap((one) => one ?? []))];
}

export type ProjectDb = Pick<DbModule, 'getCachedSessionInfo' | 'getMeta' | 'getProject' | 'listProjects' | 'listProjectFolders'>;

/** The project that has `folder`, as its own or an attached one. */
export function projectIdOfFolder(db: ProjectDb, folder: string | null | undefined): string | null {
  const has = ({ id, root }: { id: string; root: string }): boolean => root === folder || db.listProjectFolders(id).some((one) => one.path === folder);
  return (folder && db.listProjects().find(has)?.id) || null;
}

/** The project a session is in: what was saved of it, else the one that has its folder. */
export function projectIdOfSession(db: ProjectDb, sessionId: string): string | null {
  return db.getMeta(sessionId)?.projectId || projectIdOfFolder(db, db.getCachedSessionInfo(sessionId)?.projectPath);
}

export function foldersOfProject(db: ProjectDb, projectId: string | null): ProjectFolders | null {
  const project = projectId ? db.getProject(projectId) : null;
  return project ? { root: project.root, attached: db.listProjectFolders(project.id).map((one) => one.path) } : null;
}
