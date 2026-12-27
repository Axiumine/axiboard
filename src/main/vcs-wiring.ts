// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Joins the Mercurial side to the Git tab's IPC (vcs-router.ts), answers which of the two tabs a project has, and
// watches each repository with the watcher of its kind.

import type { IpcMainLike, Method, Wrappers } from './ipc/handler-types';
import { splitVcsId } from '../../shared/src/vcs-id';
import * as hgGraph from './hg-graph';
import { createHgProjects } from './hg-projects';
import type { HgProjectsDeps } from './hg-projects';
import { hgRootOf } from './hg-status';
import { hasGitEntry } from './repo-nested';
import { detectVcs } from './vcs-detect';
import { routeByVcs } from './vcs-router';
import type { VcsSide } from './vcs-router';

interface VcsWiring extends HgProjectsDeps {
  git: VcsSide;
  gitWatch: Method<Promise<unknown>>;
}

/** { ok, git, hg }: which tabs the project's page shows. */
function projectVcs(db: HgProjectsDeps['db'], id: unknown): { ok: true; git: boolean; hg: boolean } {
  const { projectId } = splitVcsId(id);
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  return { ok: true, ...detectVcs(project.root, db.listProjectFolders(projectId)) };
}

/** Keeps git-graph-repo-changed coming for a folder: from Mercurial, Git or, for one that is both, the two. */
function watcherOf(gitWatch: VcsWiring['gitWatch']): (dir: string) => Promise<unknown> {
  return (dir) => {
    const root = hgRootOf(dir);
    if (root === null) return gitWatch(dir);
    const hg = hgGraph.ensureRepoWatch(dir);
    return hasGitEntry(root) ? Promise.all([hg, gitWatch(dir)]) : hg;
  };
}

/** Registers get-project-vcs; gives the projects side the Git tab's handlers are to call, and the watcher. */
function wireVcs(ipcMain: IpcMainLike, { guarded }: Pick<Wrappers, 'guarded'>, { db, git, gitWatch, send, graph }: VcsWiring) {
  ipcMain.handle(
    'get-project-vcs',
    guarded((id: unknown) => projectVcs(db, id)),
  );
  hgGraph.init({ send });
  return { projects: routeByVcs(git, createHgProjects({ db, send, graph })), watchRepo: watcherOf(gitWatch), stopWatches: hgGraph.stopAllRepoWatches };
}

export { wireVcs };
