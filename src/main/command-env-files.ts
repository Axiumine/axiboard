// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The local.sh files of a command the app runs for a folder outside a session: a task of tasks.json and a worktree's
// post-create and pre-remove commands. The same files, in the same order, as a session started in that folder sources
// (projects.envFilesFor): the project's, then those of the attached folders it is in, the innermost last. Only files that
// exist. A command has no project of its own, so it is the one whose folder holds it most closely, and of two that hold it
// alike the one whose root that folder is; if that leaves two, none, rather than the variables of the wrong one.

import fs from 'fs';
import path from 'path';
import { ENV_FILE_NAME } from '../../shared/src/env-files-model';
import { saidBy } from '../common/unknown-values';
import { isInside, realOrResolved } from './real-path';
import { envSourcePrefix } from './shell-profiles';

interface Folder {
  projectId: string;
  path: string;
}

/** What is read of the database (db.ts). */
export interface EnvFilesDb {
  listProjects(): { id: string; root: string }[];
  listAllProjectFolders(): Folder[];
}

interface Held {
  root: string;
  folders: Folder[];
  own: boolean;
}

/** The folders of `held` that `target` is in, outermost first. */
function holding(folders: readonly Folder[], target: string): Folder[] {
  return folders.filter((folder) => isInside(target, realOrResolved(folder.path))).sort((a, b) => realOrResolved(a.path).length - realOrResolved(b.path).length);
}

/** The one project that holds `target` most closely, with its root or a folder of it. */
function projectHolding(db: EnvFilesDb, target: string): Held | null {
  const attached = db.listAllProjectFolders();
  let best: Held[] = [];
  let depth = 0;
  for (const { id, root } of db.listProjects()) {
    const folders = attached.filter((folder) => folder.projectId === id);
    const found = Math.max(
      0,
      ...[root, ...folders.map((folder) => folder.path)]
        .map((dir) => realOrResolved(dir))
        .filter((dir) => isInside(target, dir))
        .map((dir) => dir.length),
    );
    if (!found || found < depth) continue;
    if (found > depth) best = [];
    depth = found;
    const own = realOrResolved(root);
    best.push({ root, folders, own: own.length === found && isInside(target, own) });
  }
  const rooted = best.filter((held) => held.own);
  const [only = null, ...others] = rooted.length ? rooted : best;
  return others.length ? null : only;
}

/** `mainPath`: the main checkout of `folder` when it is a worktree, for one made outside its repository. */
export function commandEnvFiles(db: EnvFilesDb, folder: string, mainPath?: string | null): string[] {
  const real = realOrResolved(folder);
  const main = mainPath ? realOrResolved(mainPath) : null;
  const project = projectHolding(db, real) ?? (main ? projectHolding(db, main) : null);
  if (!project) return [];
  let owners = holding(project.folders, real);
  if (!owners.length && main && !isInside(real, realOrResolved(project.root))) {
    owners = holding(project.folders, main).slice(-1);
  }
  const files = [project.root, ...owners.map((owner) => owner.path)].map((dir) => path.join(dir, ENV_FILE_NAME));
  return [...new Map(files.map((file) => [realOrResolved(file), file])).values()].filter(isFile);
}

function isFile(file: string): boolean {
  try {
    return fs.statSync(file).isFile();
  } catch {
    return false;
  }
}

/** `command` for `shell`, after the files of the folder it runs in; alone when they cannot be read. */
export function withEnvFiles(db: EnvFilesDb, shell: string, command: string, where: { folder: string; mainPath: string | undefined }): string {
  try {
    return `${envSourcePrefix(shell, commandEnvFiles(db, where.folder, where.mainPath))}${command}`;
  } catch (err) {
    console.warn('[env-files]', saidBy(err));
    return command;
  }
}
