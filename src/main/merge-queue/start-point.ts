// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A new worktree of a repository with the queue on starts from the target branch as origin has it now: the main
// checkout may be behind what has landed. A start point the user chose is kept.

import { fieldsOf } from '../../common/unknown-values';
import { runGit } from '../factory/git-run';
import { repositoryOf } from './repositories';
import { readSettings } from './settings';
import type { SettingsStore } from './settings';
import { autoTarget } from './target';
import type { RunGit } from './worktree-git';

/** The ref a new branch starts from, or null to leave it to the Worktrees code. */
async function targetRef(store: SettingsStore, git: RunGit, projectId: string, folder: unknown): Promise<string | null> {
  const { enabled, repository, target } = readSettings(store, projectId);
  if (!enabled || !repository) return null;
  const found = await repositoryOf(git, typeof folder === 'string' && folder ? folder : repository);
  if (found?.root !== repository) return null;
  const branch = target ?? await autoTarget(git, repository);
  if (branch === null) return null;
  const ref = `refs/remotes/origin/${branch}`;
  // Without origin in reach, what was fetched before is used.
  await git(['fetch', '--quiet', 'origin', `+refs/heads/${branch}:${ref}`], repository);
  return (await git(['rev-parse', '--verify', '--quiet', ref], repository)).code === 0 ? `origin/${branch}` : null;
}

/** The app's way to make a worktree (main.ts), with that start. */
export function startingFromTarget<S, R>(
  store: SettingsStore, create: (projectId: string, spec?: S) => Promise<R>, git: RunGit = runGit,
): (projectId: string, spec?: S) => Promise<R> {
  return async (projectId, spec) => {
    const { mode, startPoint, repoPath } = fieldsOf(spec);
    const open = mode === 'new' && !(typeof startPoint === 'string' && startPoint.trim());
    const ref = open ? await targetRef(store, git, projectId, repoPath) : null;
    return create(projectId, ref === null || spec === undefined ? spec : { ...spec, startPoint: ref });
  };
}
