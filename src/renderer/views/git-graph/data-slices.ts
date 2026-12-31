// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is asked of the app for a History: the project's repositories, and one repository's commits and config (data.ts
// re-exports them).
import type { GgApiResult, GgBody, GgProject, GgRepo, GgSlice, GgState } from './types';
import { saidOr } from './view-values';
import { gitGraphApi } from './api-call';
import { pageDeps } from './page-deps';
import { gitGraphPrimaryRepo } from './state';
import { gitGraphRepoList, gitGraphSliceQuery } from './data-answers';
import type { GgSliceAnswer } from './data-answers';

export function gitGraphLoadRepositories(project: GgProject, state: GgState): Promise<GgRepo[]> {
  return gitGraphApi('getProjectGitInfo', project.id).then((result: GgApiResult | undefined) => {
    // Whether the project folder is a repository (the toolbar's git init offer): kept only when the answer says.
    if (result?.ok && result.projectFolder) state.projectFolder = result.projectFolder;
    else delete state.projectFolder;
    const list = result?.ok && result.repositories ? result.repositories : gitGraphRepoList(project);
    state.repositories = list.filter((r) => r.git !== false);
    if (!state.repositories.length) state.repositories = list;
    return state.repositories;
  });
}

/** One repository's commits, asked for; the answer says which request it is, so a stale one is told apart. */
export function gitGraphFetchSlice(project: GgProject, state: GgState, slice: GgSlice, params: { skip: number; limit: number; refsUnchanged: boolean }): Promise<GgSliceAnswer> {
  const request = ++slice.request;
  return gitGraphApi('getProjectGitGraph', project.id, slice.path, gitGraphSliceQuery(state, slice, params)).then(
    (result) => ({ slice, request, result }),
    (err: unknown) => ({ slice, request, result: { error: saidOr(err, '') } }),
  );
}

/**
 * The repository's own config, read once when it joins the History (a
 * repository's saved branches, what it shows). The primary's is the state's:
 * it is read only when the state has none yet.
 */
export function gitGraphReadSliceConfig(project: GgProject, state: GgState, body: GgBody, slice: GgSlice): Promise<void> {
  const primary = slice.path === state.selectedRepo;
  return gitGraphApi('getGitGraphRepoConfig', project.id, slice.path).then(
    (r: GgApiResult | undefined) => {
      slice.configLoaded = true;
      if (!r?.ok) return;
      if (primary) {
        pageDeps.gitGraphApplyRepoConfigToState(state, r.config);
        pageDeps.gitGraphApplyRepoConfigToSlice(slice, r.config);
        const repo = gitGraphPrimaryRepo(state);
        if (repo) void pageDeps.gitGraphMaybePromptTrust(project, state, body, repo);
      } else {
        pageDeps.gitGraphApplyRepoConfigToSlice(slice, r.config);
        pageDeps.gitGraphApplyOnLoadSelection(slice, r.config, null);
      }
    },
    () => {
      slice.configLoaded = true;
    },
  );
}
