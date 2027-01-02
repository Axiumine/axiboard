// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the computer says of a folder of New project: what Git has there, the env files a worktree would copy, and the
// repositories inside it.
import type { FolderGitAnswer, FolderRepositories, WorktreeEnvFiles } from '@axiboard/shared/remote/dto-git';
import type { Link } from '../../link/link';
import type { NewFolder } from './new-model';

async function askGit(link: Link, path: string): Promise<Partial<FolderGitAnswer>> {
  return link.has('get-folder-git-status') ? await link.request('get-folder-git-status', path).catch(() => ({ git: false })) : {};
}

const askEnvFiles = async (link: Link, path: string): Promise<WorktreeEnvFiles | null> => (link.has('list-folder-env-files') ? await link.request('list-folder-env-files', path).catch(() => null) : null);

/** An engine that cannot say leaves both ways of working open, with the folder used in place. */
export async function readFolder(link: Link, path: string): Promise<(folder: NewFolder) => Partial<NewFolder>> {
  const [git, env] = await Promise.all([askGit(link, path), askEnvFiles(link, path)]);
  const inPlace = git.git ? null : 'in-place';
  return (folder) => ({ git, envFiles: env?.files ?? [], copyEnv: new Set(env?.defaults), mode: folder.mode ?? inPlace });
}

/** The repositories inside it, every one ticked, and what could not be told of them. */
export async function findInside(link: Link, path: string): Promise<Partial<NewFolder>> {
  const answer: FolderRepositories = await link.request('find-folder-repositories', path).catch(() => ({}));
  const { repos, limited } = answer;
  if (!repos) return { scanning: false, note: 'Could not look for repositories inside this folder.' };
  const note = limited ? 'The search stopped early: some repositories may be missing.' : '';
  return { scanning: false, found: repos, foundSelected: new Set(repos.map((repo) => repo.path)), note };
}
