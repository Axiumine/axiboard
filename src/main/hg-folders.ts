// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-folders.ts — the Mercurial repositories of a project, as the Mercurial tab lists them: the boundary of every
// call that names a folder.

import path from 'path';
import { hgRootOf } from './hg-status';
import { ENV_FILE_NAME } from '../../shared/src/env-files-model';
import { ensureHgignore } from './local-ignore';
import { findNestedRepos } from './repo-nested';
import { isHgRoot } from './vcs-detect';

const LEGACY_ENV_FILE_NAME = 'local.env.sh';
const REPOS_DIR = 'repos';

export interface HgDb {
  getProject(id: string): { id: string; root?: string | null } | null | undefined;
  listProjectFolders(id: string): { path: string; mode?: string | null; sourcePath?: string | null }[];
}

export interface HgFolder {
  path: string;
  mode?: string | null;
  sourcePath?: string | null;
  /** The project folder, a repository of its own. */
  project?: boolean;
}

/** An attached folder itself when it is in a repository, else the repositories inside it. */
function reposOf(folder: HgFolder): HgFolder[] {
  if (hgRootOf(folder.path) !== null) return [folder];
  return findNestedRepos(folder.path, isHgRoot).map((dir) => ({ path: dir, mode: 'in-place' }));
}

/** The project folder first when it is a repository of its own, then the attached folders' in their order, each once. */
function hgFolders(db: HgDb, projectId: string): HgFolder[] {
  const project = db.getProject(projectId);
  if (!project) throw new Error('Project not found');
  const root = typeof project.root === 'string' && path.isAbsolute(project.root) && isHgRoot(project.root) ? project.root : null;
  const listed = db.listProjectFolders(projectId).flatMap(reposOf);
  const same = (folder: HgFolder): boolean => root !== null && path.resolve(folder.path) === path.resolve(root);
  const first: HgFolder[] = root === null ? [] : [{ ...(listed.find(same) ?? { path: root, mode: 'in-place' }), project: true }];
  const seen = new Set<string>();
  return [...first, ...listed.filter((folder) => !same(folder) && !seen.has(folder.path) && seen.add(folder.path))];
}

/**
 * A project folder under Mercurial leaves out its local files, repos/ and every attached folder inside it, as
 * projects.ts keeps the .gitignore of one under Git.
 */
function keepProjectHgignore(db: HgDb, projectId: string): void {
  const root = db.getProject(projectId)?.root;
  if (!root || !path.isAbsolute(root)) return;
  const inside = db
    .listProjectFolders(projectId)
    .map((folder) => path.relative(root, folder.path).split(path.sep).join('/'))
    .filter((rel) => rel && rel !== '..' && !rel.startsWith('../') && !path.isAbsolute(rel) && rel !== REPOS_DIR && !rel.startsWith(`${REPOS_DIR}/`));
  ensureHgignore(root, [ENV_FILE_NAME, LEGACY_ENV_FILE_NAME, REPOS_DIR, ...new Set(inside)]);
}

/** The folder when it is one of the project's repositories, by its exact path. */
function requireHgFolder(db: HgDb, projectId: unknown, folderPath: unknown): string {
  const folder = hgFolders(db, String(projectId)).find((item) => item.path === folderPath);
  if (!folder) throw new Error('Repository is not attached to this project');
  return folder.path;
}

export { hgFolders, requireHgFolder, keepProjectHgignore };
