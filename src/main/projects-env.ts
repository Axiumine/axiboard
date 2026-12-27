// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The preload files of a project's folders (projects.ts).
//
// Every project folder has a local.sh and an attached folder can have one
// of its own (env-files-model.js). Before a session or a terminal starts, its
// shell sources the ones envFilesFor() lists (main.js open-terminal).

import fs from 'fs';
import path from 'path';
import { ENV_FILE_NAME, ENV_FILE_TEMPLATE } from '../../shared/src/env-files-model';
import { isInside, realOrResolved } from './real-path';
import * as localFiles from './local-ignore';
import { codeOf, messageOf as errMessage } from '../common/unknown-values';
import { git, state } from './projects-state';
import { isDirectory, isFile, writeIfMissing } from './projects-fs';
import type { ProjectFolderRow, ProjectRow } from './projects-types';

/** The name the preload file had before: renamed once at startup, and still answered to an older phone that asks for it. */
export const LEGACY_ENV_FILE_NAME = 'local.env.sh';

interface EnvDir {
  path: string;
  kind: string;
}

/** The project folder, then each attached folder in its order, once each: where an environment file can be. */
function envFileDirs(project: ProjectRow): EnvDir[] {
  const dirs: EnvDir[] = [{ path: project.root, kind: 'project' }];
  const seen = new Set([realOrResolved(project.root)]);
  for (const folder of state.db.listProjectFolders(project.id)) {
    const real = realOrResolved(folder.path);
    if (seen.has(real)) continue;
    seen.add(real);
    dirs.push({ path: folder.path, kind: folder.mode === 'worktree' ? 'worktree' : 'folder' });
  }
  return dirs;
}

/** Rename one folder's local.env.sh to local.sh, when only the old one is there. */
async function renameLegacyEnvFile(dir: string): Promise<void> {
  const legacy = path.join(dir, LEGACY_ENV_FILE_NAME);
  const current = path.join(dir, ENV_FILE_NAME);
  if (!isFile(legacy) || fs.existsSync(current)) return;
  const wasIgnored = await localFiles.isIgnored(dir, LEGACY_ENV_FILE_NAME);
  fs.renameSync(legacy, current);
  if (wasIgnored && (await localFiles.isIgnored(dir, ENV_FILE_NAME)) === false) {
    try {
      await localFiles.excludeLocally(dir, ENV_FILE_NAME);
    } catch {
      /* the file is renamed all the same */
    }
  }
}

/**
 * Rename each folder's local.env.sh (the old name) to local.sh, when
 * only the old one is there. A file Git ignored under the old name is kept out
 * of Git under the new one, in this clone only (info/exclude).
 */
export async function migrateLegacyEnvFiles(project: ProjectRow | null | undefined): Promise<void> {
  if (!project?.root || !isDirectory(project.root)) return;
  for (const dir of envFileDirs(project)) await renameLegacyEnvFile(dir.path);
}

/**
 * The path a phone asks for, with local.env.sh (an older phone's name for the
 * file) read as local.sh when only the new one is in that folder.
 */
export function phoneEnvFilePath(projectPath: string, relativePath: string): string {
  if (relativePath !== LEGACY_ENV_FILE_NAME || typeof projectPath !== 'string') return relativePath;
  return !isFile(path.join(projectPath, LEGACY_ENV_FILE_NAME)) && isFile(path.join(projectPath, ENV_FILE_NAME)) ? ENV_FILE_NAME : relativePath;
}

/** Write the project folder's local.sh when it is missing; never creates the folder. */
export function ensureProjectEnvFile(project: { root?: string } | null | undefined): boolean {
  if (!project?.root || !isDirectory(project.root)) return false;
  return writeIfMissing(path.join(project.root, ENV_FILE_NAME), ENV_FILE_TEMPLATE);
}

/**
 * The attached folder an outside worktree belongs to (one made in the
 * Worktrees tab next to the repository): the folder of the same repository,
 * the checkout itself before another worktree of it. Empty when there is none.
 */
async function worktreeOwner(realCwd: string, folders: ProjectFolderRow[]): Promise<ProjectFolderRow[]> {
  let common: string;
  try {
    common = realOrResolved(await git.gitCommonDir(realCwd));
  } catch {
    return [];
  }
  const owners: ProjectFolderRow[] = [];
  for (const folder of folders) {
    try {
      if (realOrResolved(await git.gitCommonDir(folder.path)) === common) owners.push(folder);
    } catch {
      /* not a repository */
    }
  }
  owners.sort((a, b) => Number(a.mode === 'worktree') - Number(b.mode === 'worktree'));
  return owners.slice(0, 1);
}

/** The attached folders whose files a session in `real` sources, outermost first. */
async function ownersOf(project: ProjectRow, real: string): Promise<ProjectFolderRow[]> {
  const folders = state.db.listProjectFolders(project.id);
  let owners = folders.filter((folder) => isInside(real, realOrResolved(folder.path)));
  if (!owners.length && !isInside(real, realOrResolved(project.root))) owners = await worktreeOwner(real, folders);
  return owners.sort((a, b) => realOrResolved(a.path).length - realOrResolved(b.path).length);
}

/**
 * The environment files a session started in cwd sources, in order, only the
 * ones that exist. In the project folder (or a folder inside it that is not
 * attached): only the project's. In an attached folder: the project's, then
 * that folder's, from the outermost when attached folders nest, so the
 * innermost wins. A worktree made outside its repository counts as the
 * repository's folder.
 */
export async function envFilesFor(projectId: string, cwd?: string | null): Promise<string[]> {
  const project = state.db.getProject(projectId);
  if (!project) return [];
  const owners = await ownersOf(project, realOrResolved(cwd || project.root));
  const files: string[] = [];
  const seen = new Set<string>();
  for (const dir of [project.root, ...owners.map((folder) => folder.path)]) {
    const filePath = path.join(dir, ENV_FILE_NAME);
    const key = realOrResolved(filePath);
    if (seen.has(key) || !isFile(filePath)) continue;
    seen.add(key);
    files.push(filePath);
  }
  return files;
}

/**
 * The Preload tab's list: the project folder and each attached folder, with its
 * file, whether that exists, and whether Git ignores it (null outside a
 * repository), since a file of secrets in a repository could be committed.
 */
export async function envFilesState(projectId: string) {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const entries = await Promise.all(
    envFileDirs(project).map(async (dir) => {
      const filePath = path.join(dir.path, ENV_FILE_NAME);
      return { ...dir, filePath, exists: isFile(filePath), gitIgnored: await localFiles.isIgnored(dir.path, ENV_FILE_NAME) };
    }),
  );
  return { ok: true, fileName: ENV_FILE_NAME, entries };
}

function envFileDir(projectId: string, folderPath: unknown): { dir: EnvDir; error?: undefined } | { error: string; dir?: undefined } {
  const project = state.db.getProject(projectId);
  if (!project) return { error: 'Project not found' };
  const dir = typeof folderPath === 'string' ? envFileDirs(project).find((item) => item.path === folderPath) : null;
  if (!dir) return { error: 'Not the project folder or one of its folders' };
  return { dir };
}

/** Make the local.sh of the project folder or of an attached folder, from the template; never over one. */
export function createEnvFile(projectId: string, folderPath: unknown) {
  const { dir, error } = envFileDir(projectId, folderPath);
  if (!dir) return { error };
  const filePath = path.join(dir.path, ENV_FILE_NAME);
  try {
    fs.writeFileSync(filePath, ENV_FILE_TEMPLATE, { encoding: 'utf8', flag: 'wx' });
  } catch (err) {
    return { error: codeOf(err) === 'EEXIST' ? `${ENV_FILE_NAME} already exists` : `Could not create ${ENV_FILE_NAME}: ${errMessage(err)}` };
  }
  return { ok: true, filePath };
}

/** Keep a folder's local.sh out of Git in this clone only (info/exclude), when the user asks. */
export async function excludeEnvFile(projectId: string, folderPath: unknown) {
  const { dir, error } = envFileDir(projectId, folderPath);
  if (!dir) return { error };
  try {
    return { ok: true, ...(await localFiles.excludeLocally(dir.path, ENV_FILE_NAME)) };
  } catch (err) {
    return { error: `Could not exclude ${ENV_FILE_NAME}: ${errMessage(err)}` };
  }
}
