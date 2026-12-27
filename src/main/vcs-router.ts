// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// vcs-router.ts — sends the Git tab's calls to Git or to Mercurial.
//
// The Mercurial tab asks with the project's id scoped to Mercurial (shared/src/vcs-id.ts); every other call is
// Git's, as before. A folder is asked about by its path: Git answers first, then Mercurial.

import { splitVcsId } from '../../shared/src/vcs-id';
import { fieldsIn, isRecord } from '../common/unknown-values';
import type { Method } from './ipc/handler-types';

type Call = Method;

/** The calls both sides have, by their names in projects.ts. */
const PROJECT_CALLS = [
  'projectGitInfo',
  'initProjectGit',
  'projectGitDiff',
  'stageProjectGitFiles',
  'projectGitCommitMessage',
  'stageProjectGitLines',
  'discardProjectGitFiles',
  'ignoreProjectGitPaths',
  'readProjectGitEditFile',
  'saveProjectGitEditFile',
  'projectGitGraph',
  'projectGitGraphCommitDetail',
  'projectGitGraphCompareDetail',
  'projectGitGraphFileAtRevision',
  'projectGitGraphFileDiffBetween',
  'projectGitGraphRepoConfig',
  'setProjectGitGraphRepoConfig',
  'trustProjectGitGraphRepoConfig',
  'setProjectGitGraphAvatarsSelfHostedGitLabHost',
  'exportProjectGitGraphRepoConfig',
  'projectGitGraphUserDetails',
  'projectGitGraphRemotes',
  'projectGitGraphTagDetails',
  'projectGitGraphAvatarUrl',
  'runProjectGitGraphAction',
  'cancelProjectGitGraphAction',
] as const;

type ProjectCall = (typeof PROJECT_CALLS)[number];
type FolderCall = 'folderGitStatus' | 'folderGitInfo';
export type VcsSide = Record<ProjectCall | FolderCall, Call>;

const notRepo = (answer: unknown): boolean => isRecord(answer) && answer['git'] === false;

/** A folder's state: Git's, or Mercurial's when the folder is not in a Git repository. */
async function folderInfo(git: VcsSide, hg: VcsSide, args: unknown[]): Promise<unknown> {
  const answer = await git.folderGitInfo(...args);
  return notRepo(answer) ? hg.folderGitInfo(...args) : answer;
}

async function folderStatus(git: VcsSide, hg: VcsSide, args: unknown[]): Promise<unknown> {
  const answer = await git.folderGitStatus(...args);
  const byPath = fieldsIn(fieldsIn(answer)['byPath']);
  await Promise.all(
    Object.entries(byPath).map(async ([folder, state]) => {
      if (notRepo(state)) byPath[folder] = await hg.folderGitInfo(folder);
    }),
  );
  return answer;
}

/** One call of each name, each made by `route`. */
function forEachName<K extends string>(names: readonly K[], route: (name: K) => Call): Record<K, Call>;
function forEachName(names: readonly string[], route: (name: string) => Call): object {
  return Object.fromEntries(names.map((name) => [name, route(name)]));
}

/** The projects side of the Git tab's IPC, over both version controls. */
function routeByVcs(git: VcsSide, hg: VcsSide): VcsSide {
  const routed = forEachName(PROJECT_CALLS, (name) => (id: unknown, ...rest: unknown[]) => {
    const scoped = splitVcsId(id);
    return scoped.vcs === 'hg' ? hg[name](scoped.projectId, ...rest) : git[name](id, ...rest);
  });
  return {
    ...routed,
    folderGitInfo: (...args) => folderInfo(git, hg, args),
    folderGitStatus: (id, ...rest) => {
      const scoped = splitVcsId(id);
      return scoped.vcs === 'hg' ? hg.folderGitStatus(scoped.projectId, ...rest) : folderStatus(git, hg, [id, ...rest]);
    },
  };
}

export { routeByVcs, PROJECT_CALLS };
