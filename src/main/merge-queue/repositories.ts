// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The repositories a project's folders are in, each once, as the main checkout the queue is set up in.

import fs from 'fs';
import path from 'path';
import type { RunGit } from './worktree-git';

export interface Repository {
  /** The main checkout. */
  root: string;
  commonDir: string;
}

/** The repository a folder is in; null outside one, and for one without a main checkout beside its git folder. */
export async function repositoryOf(git: RunGit, folder: string): Promise<Repository | null> {
  if (!fs.existsSync(folder)) return null;
  const { code, stdout } = await git(['rev-parse', '--path-format=absolute', '--git-common-dir'], folder);
  if (code !== 0) return null;
  const commonDir = fs.realpathSync(stdout.trim());
  return path.basename(commonDir) === '.git' ? { root: path.dirname(commonDir), commonDir } : null;
}

/** The repositories of the folders that have a remote named origin, where the queue lands. */
export async function repositoriesOf(git: RunGit, folders: string[]): Promise<Repository[]> {
  const found = new Map<string, Repository>();
  for (const folder of folders) {
    const repository = await repositoryOf(git, folder);
    if (!repository || found.has(repository.root)) continue;
    if ((await git(['remote', 'get-url', 'origin'], repository.root)).code === 0) found.set(repository.root, repository);
  }
  return [...found.values()];
}
