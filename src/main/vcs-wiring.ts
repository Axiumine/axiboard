// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Joins the Mercurial side to the Git tab's IPC (vcs-router.ts) and answers which of the two tabs a project has.

import type { IpcMainLike, Wrappers } from './ipc/handler-types';
import { splitVcsId } from '../../shared/src/vcs-id';
import { detectVcs } from './vcs-detect';
import { routeByVcs } from './vcs-router';
import type { VcsSide } from './vcs-router';

interface VcsDb {
  getProject(id: string): { root?: string | null } | null | undefined;
  listProjectFolders(id: string): { path: string }[];
}

interface VcsWiring {
  db: VcsDb;
  git: VcsSide;
  hg: VcsSide;
}

/** { ok, git, hg }: which tabs the project's page shows. */
function projectVcs(db: VcsDb, id: unknown): { ok: true; git: boolean; hg: boolean } {
  const { projectId } = splitVcsId(id);
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return { ok: true, ...detectVcs(project.root, db.listProjectFolders(projectId)) };
}

/** Registers get-project-vcs and gives the projects side the Git tab's handlers are to call. */
function wireVcs(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, { db, git, hg }: VcsWiring): VcsSide {
  ipcMain.handle('get-project-vcs', guarded((id: unknown) => projectVcs(db, id)));
  return routeByVcs(git, hg);
}

export { wireVcs, projectVcs };
