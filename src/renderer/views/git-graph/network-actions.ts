// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The History's network actions (Fetch, Pull), one at a time, with their progress and Cancel.
import { maybe } from '../../../common/maybe';
import { present } from '../../../common/present';
import { pageDeps } from './page-deps';
import { gitGraphApi, gitGraphIsMulti } from './state';
import type { GgProject, GgState } from './types';

/** A network action: its id and parameters, and the repository it runs on when not the primary one. */
export interface GgNetworkAction {
  actionId: string;
  params: Record<string, unknown>;
  repoPath?: string | null;
}

/** A network action (Fetch, Pull), one at a time, on the primary repository, or on `repoPath` (a Pull beside another repository's branch). */
export function gitGraphRunNetworkAction(project: GgProject, state: GgState, body: HTMLElement, { actionId, params, repoPath = null }: GgNetworkAction): void {
  const repo = (state.repositories || []).find((r) => r.path === (repoPath || state.selectedRepo));
  if (!repo || state.progress) return;
  // The progress events name the folder the action runs in.
  state.progress = { actionId, text: `Running ${actionId}…`, folderPath: repo.path };
  state.error = '';
  pageDeps.gitGraphPaint(project, state, body);
  void gitGraphApi('runGitGraphAction', project.id, repo.path, actionId, params).then((result) => {
    state.progress = null;
    if (!maybe(result)?.ok) {
      // A reload's own `reset` immediately clears state.error, which would
      // otherwise erase the failure it's meant to report before the user
      // ever sees it — only reload (and let that reload's own outcome own
      // the error state) once the action itself actually succeeded.
      state.error = maybe(result)?.error || `${actionId} failed.`;
      pageDeps.gitGraphPaint(project, state, body);
      return;
    }
    // Only that repository changed (a fetch, a pull): the others are left as they are.
    if (gitGraphIsMulti(state)) void pageDeps.gitGraphReloadSlice({ project, state, body }, repo.path, { keepScroll: true });
    else void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true });
  });
}

/** The progress bar's Cancel: the running action of the folder it runs in. */
export function gitGraphCancelProgress(project: GgProject, state: GgState): void {
  const current = present(state.progress, 'running action');
  const path = current.folderPath || state.selectedRepo;
  const repo = (state.repositories || []).find((r) => r.path === path);
  if (repo) void gitGraphApi('cancelGitGraphAction', project.id, repo.path, current.actionId);
}
