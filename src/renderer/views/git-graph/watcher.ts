// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's auto-refresh and progress streaming (project-git-graph-view.js,
// lines 2966-3022).
//
// Bound exactly once at module load (not per render, not per project): the
// #git-workspace-view element this view paints into is recreated whenever the
// Git subview or the project tab changes, so a handler that closed over a particular `body`/
// `project` would silently stop firing (or keep painting into a detached
// node) the moment the user left and came back to this tab. Resolving the
// active project/state/body fresh, at event time, means one listener stays
// correct across the whole session.
import type { GgProject, GgState } from './types';
import { gitGraphIsMulti, gitGraphShownRepos, gitGraphTabState } from './state';
import { pageDeps } from './page-deps';
import { gitGraphNotify } from './root';
import { gitGraphIsUncommittedOpen } from './details';
import { maybe } from '../../../common/maybe';

let gitGraphWatcherBound = false;

/** The page's events as the preload gives them (each on* returns an unsubscribe, which this view never used); a page may have neither. */
type GitGraphEvents = Partial<Pick<Window['api'], 'onGitGraphRepoChanged' | 'onGitGraphActionProgress'>>;

/** The project of the tab on screen: the project page's selectedProject(). */
function activeProject(): GgProject | null {
  return pageDeps.selectedProject() ?? null;
}

/** A History that shows the repository of `folderPath` reads the change when it is next shown. */
function markStale(folderPath: string): void {
  for (const other of gitGraphTabState.values()) {
    if (other.repositories && gitGraphShownRepos(other).some((r) => r.path === folderPath)) other.stale = true;
  }
}

/** The folder the progress events of the running action name. */
const actionFolder = (state: GgState): string | null | undefined => state.progress?.folderPath || state.selectedRepo;

export function gitGraphEnsureWatcherBound(): void {
  if (gitGraphWatcherBound) return;
  gitGraphWatcherBound = true;
  if (typeof window === 'undefined' || !maybe(window.api)) return;
  const api: GitGraphEvents = window.api;

  if (typeof api.onGitGraphRepoChanged === 'function') {
    api.onGitGraphRepoChanged((folderPath, info) => {
      // A History not on screen reads the change when it is next shown.
      markStale(folderPath);
      const project = activeProject();
      if (!project || !pageDeps.gitGraphStillActive(project)) return;
      const state = gitGraphTabState.get(project.id);
      // Any repository shown counts; the others are left as they are.
      if (!state || !gitGraphShownRepos(state).some((r) => r.path === folderPath)) return;
      const body = document.getElementById('git-workspace-view');
      if (!body) return;
      // Only the working tree moved: refresh the Uncommitted Changes row in
      // place, without scrolling back to the top or dropping loaded commits.
      // So too with the Uncommitted Changes open: staging there moves the
      // index, and the panel stays where it is while the rows are read again.
      const keepScroll = !!(info && info.workingTree) || gitGraphIsUncommittedOpen(state);
      if (gitGraphIsMulti(state)) void pageDeps.gitGraphReloadSlice({ project, state, body }, folderPath, { keepScroll });
      else void pageDeps.gitGraphLoadGraph(project, state, body, { reset: true, keepScroll });
    });
  }

  // Streams the fetch/push/pull progress text into the already-rendered
  // progress bar. Updates the existing node's textContent directly rather
  // than a full gitGraphPaint() re-render, since git can emit several
  // \r-terminated progress lines per second and a full innerHTML rebuild on
  // every one would be wasteful and would fight the user's scroll position.
  if (typeof api.onGitGraphActionProgress === 'function') {
    api.onGitGraphActionProgress(({ folderPath, actionId, text } = {}) => {
      const project = activeProject();
      if (!project || !pageDeps.gitGraphStillActive(project)) return;
      const state = gitGraphTabState.get(project.id);
      if (!state || !state.progress || folderPath !== actionFolder(state) || actionId !== state.progress.actionId) return;
      state.progress.text = text;
      // The bar's text redraws (GitGraphProgressBar), not the whole tab.
      gitGraphNotify(state, 'progress');
    });
  }
}
