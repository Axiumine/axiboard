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
import type { GgProject } from './types';
import { gitGraphIsMulti, gitGraphShownRepos, gitGraphTabState } from './state';
import { pageDeps } from './page-deps';
import { gitGraphLoadGraph, gitGraphReloadSlice, gitGraphStillActive } from './data';
import { gitGraphNotify } from './root';
import { gitGraphIsUncommittedOpen } from './details';

let gitGraphWatcherBound = false;

/** The page's events as the preload gives them (each on* returns an unsubscribe, which this view never used); a page may have neither. */
type GitGraphEvents = Partial<Pick<Window['api'], 'onGitGraphRepoChanged' | 'onGitGraphActionProgress'>>;

/** The project of the tab on screen: the project page's selectedProject(). */
function activeProject(): GgProject | null {
  return pageDeps.selectedProject() ?? null;
}

export function gitGraphEnsureWatcherBound(): void {
  if (gitGraphWatcherBound) return;
  gitGraphWatcherBound = true;
  if (typeof window === 'undefined' || !window.api) return;
  const api: GitGraphEvents = window.api;

  if (typeof api.onGitGraphRepoChanged === 'function') {
    api.onGitGraphRepoChanged((folderPath, info) => {
      // A History not on screen reads the change when it is next shown.
      for (const other of gitGraphTabState.values()) {
        if (other.repositories && gitGraphShownRepos(other).some((r) => r.path === folderPath)) other.stale = true;
      }
      const project = activeProject();
      if (!project || !gitGraphStillActive(project)) return;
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
      if (gitGraphIsMulti(state)) void gitGraphReloadSlice({ project, state, body }, folderPath, { keepScroll });
      else void gitGraphLoadGraph(project, state, body, { reset: true, keepScroll });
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
      if (!project || !gitGraphStillActive(project)) return;
      const state = gitGraphTabState.get(project.id);
      if (!state || !state.progress || folderPath !== (state.progress.folderPath || state.selectedRepo) || actionId !== state.progress.actionId) return;
      state.progress.text = text;
      // The bar's text redraws (GitGraphProgressBar), not the whole tab.
      gitGraphNotify(state, 'progress');
    });
  }
}

// --- Changes made elsewhere in the app ---

/** The index or HEAD moved in a project's repositories: read them again when the History is next shown. */
export function gitGraphMarkStale(projectId: string): void {
  const state = gitGraphTabState.get(projectId);
  if (state && state.repositories) state.stale = true;
}

/** After a commit attempt (git-commit-dialog.js): read again now when the History is on screen. */
export function gitGraphRefreshAfterCommit(projectId: string): void {
  const state = gitGraphTabState.get(projectId);
  if (!state || !state.repositories) return;
  const project = pageDeps.selectedProject() ?? null;
  const body = typeof document !== 'undefined' ? document.getElementById('git-workspace-view') : null;
  if (body && project && project.id === projectId && gitGraphStillActive(project)) {
    void gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
  } else {
    state.stale = true;
  }
}
