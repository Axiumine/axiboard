// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph tab's data: layout and row assembly, loading one repository or
// several, the slices' requests, what happens when the repository changes
// elsewhere, and the tab's entry point (renderProjectGitGraphTab). Ported 1:1
// from project-git-graph-view.js.
import { repoPagePlan } from '../../../../shared/src/repo-selection';
import type { GgBody, GgProject, GgRepo, GgRow, GgSlice, GgState } from './types';
import {
  gitGraphBuildLayoutInput, gitGraphMergeSlices, gitGraphNamespaceRows, gitGraphRepoKey, gitGraphResolveLayoutFn,
} from './render';
import type { GgMergeSlice, GgStash, GgUncommitted } from './render';
import type { GgApiResult } from './state';
import { pageDeps } from './page-deps';
import {
  GG_INITIAL_LOAD, GG_LOAD_MORE, gitGraphAdoptPrimary, gitGraphApi, gitGraphCopySettings, gitGraphIsMulti,
  gitGraphLoadUiPrefs, gitGraphMirrorPrimary, gitGraphPrimaryRepo, gitGraphRepoName, gitGraphRepoTag, gitGraphSelectionKey, gitGraphShownRepos,
  gitGraphSaveUiPrefs, gitGraphState, gitGraphSyncSlices, gitGraphTabState, gitGraphTakeSelection, gitGraphWhileShown,
} from './state';
import { createElement } from 'react';
import { GitGraphReadingRepository, gitGraphClearForSelection, gitGraphPaint } from './paint';
import { gitGraphDraw } from './root';
import { gitGraphIsUncommittedOpen, gitGraphOpenDetails } from './details';
import { gitGraphBindKeyboard } from './keyboard';
import { gitGraphEnsureWatcherBound } from './watcher';

/** A project as the repository list reads it (project.root is the project's own folder). */
export type GgRepoListProject = GgProject & { root?: string | null };

/** What the loaders take: reset (from the first commit), keepScroll (a quiet reload). */
export interface GgLoadOpts {
  reset?: boolean;
  keepScroll?: boolean;
  preserveScroll?: boolean;
}

// --- Layout / row assembly ---

export function gitGraphMergedRows(state: GgState): GgRow[] {
  return gitGraphBuildLayoutInput(state.rawCommits || [], (state.stashes || []) as GgStash[], state.uncommitted as GgUncommitted | null, state.headHash) as GgRow[];
}

/** The rows of the repositories shown, merged into one list (gitGraphMergeSlices), in the order of the tabs. */
export function gitGraphMultiRows(state: GgState) {
  const slices = gitGraphShownRepos(state).map(repo => state.slices.get(repo.path)).filter(Boolean) as GgSlice[];
  for (const slice of slices) slice.tag = gitGraphRepoTag(state, slice.path);
  return { slices, merged: gitGraphMergeSlices(slices as unknown as GgMergeSlice[], state.order) };
}

export function gitGraphRecomputeLayout(state: GgState): void {
  if (gitGraphIsMulti(state) && state.slices && state.slices.size) {
    // Each repository's lanes side by side: the layout reads only hashes and parents, which are keys here.
    const { slices, merged } = gitGraphMultiRows(state);
    state.rows = merged.rows as GgRow[];
    state.multiHeld = merged.held;
    state.multiLists = merged.lists;
    state.hasMore = merged.hasMore;
    state.childrenByHash = gitGraphComputeChildren(slices.flatMap(slice => gitGraphNamespaceRows(slice.rawCommits, slice.tag as string, slice.path) as GgRow[]));
  } else {
    state.rows = gitGraphMergedRows(state);
  }
  const layoutFn = gitGraphResolveLayoutFn() as (rows: GgRow[], order: string, opts: { firstParentOnly: boolean }) => GgState['layout'];
  state.layout = layoutFn(state.rows, state.order, { firstParentOnly: state.firstParentOnly });
}

/** hash -> [{hash, parents}] for every commit that names it as a parent (git-graph-menus.js's Drop… visibility rule needs this; git log alone only gives parents, never children). */
export function gitGraphComputeChildren(rawCommits: GgRow[] | null | undefined): Map<string, { hash: string; parents: string[] }[]> {
  const map = new Map<string, { hash: string; parents: string[] }[]>();
  for (const commit of rawCommits || []) {
    for (const parentHash of commit.parents || []) {
      if (!map.has(parentHash)) map.set(parentHash, []);
      (map.get(parentHash) as { hash: string; parents: string[] }[]).push({ hash: commit.hash, parents: commit.parents as string[] });
    }
  }
  return map;
}

// --- Data loading ---

export function gitGraphRepoList(project: GgRepoListProject): GgRepo[] {
  const seen = new Set<string>();
  const list: GgRepo[] = [];
  for (const path of [project.root, ...((project.folders || []).map(f => f.path))]) {
    if (path && !seen.has(path)) { seen.add(path); list.push({ path }); }
  }
  return list;
}

export function gitGraphLoadRepositories(project: GgProject, state: GgState): Promise<GgRepo[]> {
  return gitGraphApi('getProjectGitInfo', project.id).then((result) => {
    // Whether the project folder is a repository (the toolbar's git init offer): kept only when the answer says.
    if (result && result.ok && result.projectFolder) state.projectFolder = result.projectFolder;
    else delete state.projectFolder;
    const list = (result && result.ok && result.repositories) ? result.repositories : gitGraphRepoList(project);
    state.repositories = list.filter(r => r.git !== false);
    if (!state.repositories.length) state.repositories = list;
    return state.repositories;
  });
}

export function gitGraphLoadGraph(project: GgProject, state: GgState, body: GgBody, opts: GgLoadOpts = {}): Promise<void> {
  const repo = (state.repositories || []).find(r => r.path === state.selectedRepo) || (state.repositories || []).find(r => !r.error) || (state.repositories || [])[0];
  if (!repo) return Promise.resolve();
  state.selectedRepo = repo.path;
  state.stale = false;
  if (gitGraphIsMulti(state)) return gitGraphLoadMultiGraph(project, state, body, opts);
  if (state.slices && state.slices.size) state.slices.clear();
  const reset = opts.reset !== false;
  if (reset) gitGraphTakeSelection(state);
  // A quiet reload (the working tree changed under an open graph) keeps the
  // rows on screen until the new ones arrive and reloads as many as were
  // loaded, so the table neither blanks nor jumps.
  const quiet = reset && !!opts.keepScroll && (state.rawCommits || []).length > 0;
  if (reset && !quiet) { state.skip = 0; state.rawCommits = []; }
  const limit = quiet
    ? Math.min(5000, Math.max(state.initialLoad || GG_INITIAL_LOAD, (state.rawCommits as GgRow[]).length))
    : (reset ? (state.initialLoad || GG_INITIAL_LOAD) : (state.loadMore || GG_LOAD_MORE));
  const request = ++state.request;
  if (!quiet) {
    if (reset) { state.loading = true; state.error = ''; } else { state.loadingMore = true; }
    // This interim repaint (setting the loading-more flag before the fetch
    // even resolves) must preserve scroll too — Load More is triggered by
    // scrolling near the bottom, so a bare gitGraphPaint() here would already
    // reset the table to the top before any new rows arrive.
    gitGraphPaint(project, state, body, { preserveScroll: !reset });
  }

  return gitGraphApi('getProjectGitGraph', project.id, repo.path, {
    branches: state.branchSelection,
    tags: state.tagSelection,
    order: state.order,
    limit,
    skip: quiet ? 0 : state.skip,
    firstParentOnly: state.firstParentOnly,
    includeReflogCommits: state.includeReflogCommits,
    showRemote: state.showRemoteBranches,
    showTags: state.showTags,
    showStashes: state.showStashesPref,
    refsUnchanged: !reset,
  }).then((result) => {
    if (request !== state.request) return;
    state.loading = false;
    state.loadingMore = false;
    if (!result || !result.ok) {
      state.error = (result && result.error) || 'Could not load the commit graph.';
      gitGraphPaint(project, state, body);
      return;
    }
    const incoming = result.commits || [];
    const rawCommits = reset ? incoming : [...(state.rawCommits || []), ...incoming];
    state.rawCommits = rawCommits;
    if (result.refs) state.refs = result.refs;
    state.stashes = result.stashes || [];
    state.uncommitted = state.showUncommittedChangesPref !== false ? (result.uncommitted || null) : null;
    state.stagedCount = result.uncommitted?.stagedCount || 0;
    state.headHash = (rawCommits.find(c => c.isHead) || ({} as Partial<GgRow>)).hash || state.headHash;
    state.headBranchName = ((state.refs && state.refs.heads || []).find(h => h.isHead) || ({} as { name?: string })).name || null;
    state.childrenByHash = gitGraphComputeChildren(rawCommits);
    state.hasMore = !!result.hasMore;
    state.skip = rawCommits.length;
    gitGraphRecomputeLayout(state);
    // Load More only appends rows and must never disturb the table's scroll
    // position; a fresh load (repo/filter change) naturally lands at the top
    // of a different row set, so only the former asks gitGraphPaint to
    // preserve it. The one-off preference/remotes reloads below repaint again
    // afterwards, which is always a `reset` repaint and so never needs it.
    gitGraphPaint(project, state, body, { preserveScroll: !reset || quiet });
    if (state.pendingFocusHash) gitGraphFocusPending(project, state, body);
    if (state.pendingUncommittedRepo) gitGraphOpenPendingUncommitted(project, state, body);
    // Remotes, repository settings and preferences don't change with the
    // working tree; a quiet reload leaves them (and their repaints) alone.
    if (reset && !quiet) {
      gitGraphApi('getGitGraphRemotes', project.id, repo.path).then(gitGraphWhileShown(state, repo.path, (r) => {
        state.remotes = (r && r.ok && r.remotes) || [];
        if (body.isConnected && gitGraphStillActive(project)) gitGraphPaint(project, state, body);
      }));
      gitGraphApi('getGitGraphRepoConfig', project.id, repo.path).then(gitGraphWhileShown(state, repo.path, (r) => {
        if (!(r && r.ok)) return;
        pageDeps.gitGraphApplyRepoConfigToState(state, r.config);
        void pageDeps.gitGraphMaybePromptTrust(project, state, body, repo);
      }));
      gitGraphApi('getGitGraphGlobalPreferences').then((r) => {
        if (r && r.ok) pageDeps.gitGraphApplyGlobalPrefsToState(state, r.preferences);
      });
    }
  }).catch((err) => {
    if (request !== state.request) return;
    state.loading = false;
    state.loadingMore = false;
    state.error = err?.message || 'Could not load the commit graph.';
    gitGraphPaint(project, state, body);
  });
}

/**
 * A commit asked for from elsewhere (a file's Timeline on the Files tab):
 * select it and open its details once its row is loaded, loading a few more
 * pages if it is further down. Not shown by the current filters: left alone.
 */
export function gitGraphFocusPending(project: GgProject, state: GgState, body: GgBody): void {
  const hash = state.pendingFocusHash;
  if (!hash) return;
  // Asked for by its plain hash and the repository's path: with several
  // repositories shown the row is "<tag>:<hash>".
  const tag = state.pendingFocusRepo && gitGraphIsMulti(state) ? gitGraphRepoTag(state, state.pendingFocusRepo) : null;
  const key = tag ? gitGraphRepoKey(tag, hash) : hash;
  const row = (state.rows || []).find(r => r.hash === key);
  if (row) {
    state.pendingFocusHash = null;
    state.focusTries = 0;
    state.selectedHash = row.hash;
    gitGraphOpenDetails(project, state, body, row);
    return;
  }
  if (state.hasMore && !state.loadingMore && (state.focusTries = (state.focusTries || 0) + 1) <= 5) {
    void gitGraphLoadGraph(project, state, body, { reset: false });
    return;
  }
  state.pendingFocusHash = null;
  state.focusTries = 0;
}

/**
 * The Uncommitted Changes of a repository asked for from elsewhere (a
 * worktree's "Show in the Git tab"): its row opened once it is loaded. A
 * working tree with nothing to commit has no such row: nothing opens.
 */
export function gitGraphOpenPendingUncommitted(project: GgProject, state: GgState, body: GgBody): void {
  const repoPath = state.pendingUncommittedRepo;
  if (!repoPath) return;
  state.pendingUncommittedRepo = null;
  const tag = gitGraphIsMulti(state) ? gitGraphRepoTag(state, repoPath) : null;
  if (!tag && state.selectedRepo !== repoPath) return;
  const key = tag ? gitGraphRepoKey(tag, '#uncommitted') : '#uncommitted';
  if (gitGraphIsUncommittedOpen(state) && (state.detailsData as { hash?: string }).hash === key) return;
  const row = (state.rows || []).find(r => r.hash === key);
  if (!row) return;
  state.selectedHash = row.hash;
  gitGraphOpenDetails(project, state, body, row);
}

// --- Loading several repositories at once ---

/** What the shown repositories are asked for besides what they all share (order, first parent, Show Remote). */
export function gitGraphSliceQuery(state: GgState, slice: GgSlice, { skip, limit, refsUnchanged }: { skip: number; limit: number; refsUnchanged: boolean }): Record<string, unknown> {
  return {
    branches: slice.branchSelection,
    tags: slice.tagSelection,
    order: state.order,
    limit,
    skip,
    firstParentOnly: state.firstParentOnly,
    includeReflogCommits: slice.includeReflogCommits,
    showRemote: state.showRemoteBranches,
    showTags: slice.showTags,
    showStashes: slice.showStashesPref,
    refsUnchanged,
  };
}

/** One repository's answer, with which request it is. */
export interface GgSliceAnswer {
  slice: GgSlice;
  request: number;
  result: GgApiResult;
}

/** One repository's commits, asked for; the answer says which request it is, so a stale one is told apart. */
export function gitGraphFetchSlice(project: GgProject, state: GgState, slice: GgSlice, params: { skip: number; limit: number; refsUnchanged: boolean }): Promise<GgSliceAnswer> {
  const request = ++slice.request;
  return gitGraphApi('getProjectGitGraph', project.id, slice.path, gitGraphSliceQuery(state, slice, params))
    .then(result => ({ slice, request, result }), err => ({ slice, request, result: { error: (err && err.message) || '' } }));
}

/** An answer onto its slice. False when a newer request of that repository has been made since (this one is stale). */
export function gitGraphApplySliceResult(slice: GgSlice, request: number, result: GgApiResult | null | undefined, reset: boolean): boolean {
  if (request !== slice.request) return false;
  if (!result || !result.ok) {
    slice.error = (result && result.error) || 'Could not load the commit graph.';
    return true;
  }
  slice.error = '';
  const incoming = result.commits || [];
  slice.rawCommits = reset ? incoming : [...(slice.rawCommits || []), ...incoming];
  if (result.refs) slice.refs = result.refs;
  slice.stashes = result.stashes || [];
  slice.uncommitted = slice.showUncommittedChangesPref !== false ? (result.uncommitted || null) : null;
  slice.stagedCount = result.uncommitted?.stagedCount || 0;
  slice.headHash = (slice.rawCommits.find(c => c.isHead) || ({} as Partial<GgRow>)).hash || slice.headHash;
  slice.headBranchName = ((slice.refs && slice.refs.heads || []).find(h => h.isHead) || ({} as { name?: string })).name || null;
  slice.hasMore = !!result.hasMore;
  return true;
}

/** Commits asked for each repository the first time: enough that together they fill the table, at least 100 each. */
export function gitGraphPerRepoLimit(state: GgState, count: number): number {
  return Math.max(100, Math.ceil((state.initialLoad || GG_INITIAL_LOAD) / Math.max(1, count)));
}

/**
 * The repository's own config, read once when it joins the History (a
 * repository's saved branches, what it shows). The primary's is the state's:
 * it is read only when the state has none yet.
 */
export function gitGraphReadSliceConfig(project: GgProject, state: GgState, body: GgBody, slice: GgSlice): Promise<void> {
  const primary = slice.path === state.selectedRepo;
  return gitGraphApi('getGitGraphRepoConfig', project.id, slice.path).then((r) => {
    slice.configLoaded = true;
    if (!(r && r.ok)) return;
    if (primary) {
      pageDeps.gitGraphApplyRepoConfigToState(state, r.config);
      pageDeps.gitGraphApplyRepoConfigToSlice(slice, r.config);
      const repo = gitGraphPrimaryRepo(state);
      if (repo) void pageDeps.gitGraphMaybePromptTrust(project, state, body, repo);
    } else {
      pageDeps.gitGraphApplyRepoConfigToSlice(slice, r.config);
      pageDeps.gitGraphApplyOnLoadSelection(slice, r.config, null);
    }
  }, () => { slice.configLoaded = true; });
}

/** What every load of a History of several ends with: the merge, the layout, the paint. */
export function gitGraphFinishMulti(project: GgProject, state: GgState, body: GgBody, opts: { preserveScroll?: boolean } = {}): void {
  const slices = [...state.slices.values()];
  const failed = slices.filter(slice => slice.error);
  state.loading = false;
  state.loadingMore = false;
  if (slices.length && failed.length === slices.length) {
    state.error = failed.map(slice => `${gitGraphRepoName(state, slice.path)}: ${slice.error}`).join('; ');
    gitGraphPaint(project, state, body);
    return;
  }
  gitGraphRecomputeLayout(state);
  gitGraphMirrorPrimary(state);
  gitGraphPaint(project, state, body, { preserveScroll: !!opts.preserveScroll });
  if (state.pendingFocusHash) gitGraphFocusPending(project, state, body);
  if (state.pendingUncommittedRepo) gitGraphOpenPendingUncommitted(project, state, body);
}

export function gitGraphLoadMultiGraph(project: GgProject, state: GgState, body: GgBody, opts: GgLoadOpts = {}): Promise<void> {
  const repos = gitGraphShownRepos(state);
  const reset = opts.reset !== false;
  // A quiet reload (a working tree changed under an open History) keeps the
  // rows on screen until the new ones arrive and reloads as many as were loaded.
  const quiet = reset && !!opts.keepScroll && (state.rows || []).length > 0;
  if (!repos.some(r => r.path === state.selectedRepo)) {
    // The primary is not one that can be shown (not a Git repository): the first one takes over.
    state.selectedRepo = repos[0].path;
    gitGraphAdoptPrimary(state);
  }
  gitGraphSyncSlices(state, repos);
  const slices = repos.map(r => state.slices.get(r.path)) as GgSlice[];
  const request = ++state.request;
  if (reset) gitGraphTakeSelection(state);

  if (!reset) return gitGraphLoadMoreMulti(project, state, body, slices, request);

  if (!quiet) {
    for (const slice of slices) { slice.rawCommits = []; slice.error = ''; }
    state.loading = true;
    state.error = '';
    gitGraphPaint(project, state, body);
  }
  const perRepo = gitGraphPerRepoLimit(state, slices.length);
  return Promise.all(slices.filter(slice => !slice.configLoaded).map(slice => gitGraphReadSliceConfig(project, state, body, slice)))
    .then((): Promise<GgSliceAnswer[]> | null => {
      if (request !== state.request) return null;
      gitGraphCopySettings(state, state.slices.get(state.selectedRepo as string) as GgSlice); // the primary's slice, synced above
      return Promise.all(slices.map(slice => gitGraphFetchSlice(project, state, slice, {
        skip: 0,
        limit: quiet ? Math.min(5000, Math.max(perRepo, slice.rawCommits.length)) : perRepo,
        refsUnchanged: false,
      })));
    })
    .then((answers) => {
      if (!answers || request !== state.request) return;
      for (const { slice, request: asked, result } of answers) gitGraphApplySliceResult(slice, asked, result, true);
      gitGraphFinishMulti(project, state, body, { preserveScroll: quiet });
      // Remotes and preferences don't change with the working tree.
      if (quiet) return;
      Promise.all(slices.map(slice => gitGraphApi('getGitGraphRemotes', project.id, slice.path).then((r) => { slice.remotes = (r && r.ok && r.remotes) || []; })))
        .then(() => {
          gitGraphMirrorPrimary(state);
          if (body.isConnected && gitGraphStillActive(project)) gitGraphPaint(project, state, body, { preserveScroll: true });
        });
      gitGraphApi('getGitGraphGlobalPreferences').then((r) => {
        if (r && r.ok) pageDeps.gitGraphApplyGlobalPrefsToState(state, r.preferences);
      });
    })
    .catch((err) => {
      if (request !== state.request) return;
      state.loading = false;
      state.loadingMore = false;
      state.error = (err && err.message) || 'Could not load the commit graph.';
      gitGraphPaint(project, state, body);
    });
}

/** Load More: only the repositories the merge needs more of (RepoSelection.repoPagePlan), each from the commits it holds. */
export function gitGraphLoadMoreMulti(project: GgProject, state: GgState, body: GgBody, slices: GgSlice[], request: number): Promise<void> {
  const want = state.loadMore || GG_LOAD_MORE;
  const plan = repoPagePlan((state.multiLists || []) as Parameters<typeof repoPagePlan>[0], (state.multiHeld || {}) as Parameters<typeof repoPagePlan>[1], want);
  const chosen = slices.filter(slice => plan.includes(slice.tag as string));
  if (!chosen.length) {
    state.hasMore = false;
    gitGraphPaint(project, state, body, { preserveScroll: true });
    return Promise.resolve();
  }
  state.loadingMore = true;
  gitGraphPaint(project, state, body, { preserveScroll: true });
  return Promise.all(chosen.map(slice => gitGraphFetchSlice(project, state, slice, { skip: slice.rawCommits.length, limit: want, refsUnchanged: true })))
    .then((answers) => {
      if (request !== state.request) return;
      for (const { slice, request: asked, result } of answers) gitGraphApplySliceResult(slice, asked, result, false);
      gitGraphFinishMulti(project, state, body, { preserveScroll: true });
    });
}

/**
 * One repository read again, the others left as they are: a working tree
 * that changed, a branch picked, an action that ran. keepScroll reloads as
 * many commits as were loaded and leaves the table where it was.
 */
export function gitGraphReloadSlice(project: GgProject, state: GgState, body: GgBody, path: string, opts: GgLoadOpts = {}): Promise<void> {
  const slice = state.slices && state.slices.get(path);
  if (!slice || !gitGraphIsMulti(state)) return gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: !!opts.keepScroll });
  state.stale = false;
  if (path === state.selectedRepo) gitGraphCopySettings(state, slice);
  const perRepo = gitGraphPerRepoLimit(state, gitGraphShownRepos(state).length);
  const limit = opts.keepScroll ? Math.min(5000, Math.max(perRepo, slice.rawCommits.length)) : perRepo;
  return gitGraphFetchSlice(project, state, slice, { skip: 0, limit, refsUnchanged: false }).then(({ request, result }) => {
    if (!gitGraphApplySliceResult(slice, request, result, true)) return;
    if (!body.isConnected || !gitGraphStillActive(project)) return;
    state.error = '';
    gitGraphFinishMulti(project, state, body, { preserveScroll: !!opts.keepScroll });
  });
}

export function gitGraphStillActive(project: GgProject): boolean {
  return pageDeps.selectedProject()?.id === project.id &&
    pageDeps.projectTab(project) === 'git' &&
    pageDeps.projectGitView(project) === 'history';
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

// --- The project folder put under Git ---

/**
 * git init in the project folder (the toolbar's offer while it is not a
 * repository): the repositories are read again and the project folder's,
 * now the first tab ("project"), is shown alone. A failure is said beside the
 * button, which stays.
 */
export function gitGraphInitProjectFolder(project: GgProject, state: GgState, body: GgBody): Promise<void> {
  if (state.projectFolderBusy) return Promise.resolve();
  state.projectFolderBusy = true;
  state.projectFolderError = '';
  gitGraphPaint(project, state, body, { preserveScroll: true });
  const failed = (error: string) => {
    state.projectFolderBusy = false;
    state.projectFolderError = error || 'Could not initialize Git in the project folder.';
    if (body.isConnected && gitGraphStillActive(project)) gitGraphPaint(project, state, body, { preserveScroll: true });
  };
  return gitGraphApi('initProjectFolderGit', project.id).then((result) => {
    if (!result || !result.ok) { failed((result && result.error) || ''); return; }
    state.projectFolderBusy = false;
    const root = typeof result.path === 'string' ? result.path : (state.projectFolder && state.projectFolder.path) || '';
    state.projectFolder = { path: root, git: true };
    if (root) { state.selectedRepo = root; state.selectedRepos = [root]; }
    gitGraphClearForSelection(state);
    if (state.slices) state.slices.clear();
    // The repository shown before is not this one: its HEAD, refs and commits go
    // (a load keeps the HEAD it had when none of the new commits is HEAD, and a
    // repository just made has no commit yet).
    state.headHash = null;
    state.headBranchName = null;
    state.rawCommits = [];
    state.refs = null;
    state.stashes = [];
    state.uncommitted = null;
    delete state.loadedKey;
    state.repositories = null;
    gitGraphSaveUiPrefs(project.id, state);
    if (body.isConnected && gitGraphStillActive(project)) renderProjectGitGraphTab(project, body);
  }, (err: unknown) => failed((err as Error)?.message || ''));
}

// --- Entry point ---

export function renderProjectGitGraphTab(project: GgProject, body: GgBody): void {
  const state = gitGraphState(project.id);
  const prefs = gitGraphLoadUiPrefs(project.id);
  Object.assign(state, {
    selectedRepo: state.selectedRepo || prefs.selectedRepo || null,
    selectedRepos: (state.selectedRepos && state.selectedRepos.length) ? state.selectedRepos : (Array.isArray(prefs.selectedRepos) ? prefs.selectedRepos : []),
    columns: prefs.columns || state.columns,
    columnWidths: prefs.columnWidths || state.columnWidths,
    branchSelection: prefs.branchSelection || state.branchSelection,
    tagSelection: prefs.tagSelection || state.tagSelection,
    refSort: prefs.refSort || state.refSort,
    showRemoteBranches: prefs.showRemoteBranches !== undefined ? prefs.showRemoteBranches : state.showRemoteBranches,
    order: prefs.order || state.order,
  });
  body.className = 'git-workspace-view gg-tab-body';
  gitGraphBindKeyboard(project, state, body);
  gitGraphEnsureWatcherBound();

  // project.folders can change while this tab isn't the one being painted
  // (e.g. Attach Folder… from the Settings tab) — state.repositories is
  // cached per project id across tab switches, so without this check a
  // newly-attached folder would never appear here until the app restarts.
  const freshPaths = gitGraphRepoList(project).map(r => r.path);
  const cachedPaths = (state.repositories || []).map(r => r.path);
  const repositoriesStale = !!state.repositories && !gitGraphSameStringSet(cachedPaths, freshPaths);

  if (state.repositories && !repositoriesStale) {
    // Another view handed over other repositories (Pull Requests, Worktrees):
    // what is loaded is of the ones it showed before.
    if (state.loadedKey && state.loadedKey !== gitGraphSelectionKey(state)) {
      gitGraphClearForSelection(state);
      void gitGraphLoadGraph(project, state, body, { reset: true });
      return;
    }
    gitGraphPaint(project, state, body);
    // Staged or committed meanwhile: what is on screen stays until the new rows arrive.
    if (state.stale) void gitGraphLoadGraph(project, state, body, { reset: true, keepScroll: true });
    else if (state.pendingUncommittedRepo) gitGraphOpenPendingUncommitted(project, state, body);
    return;
  }
  // A list that was empty had no graph loaded (the project folder just put
  // under Git, a first folder attached): it is read as on the first load.
  const firstLoad = !state.repositories || !cachedPaths.length;
  if (firstLoad) gitGraphDraw(body, createElement(GitGraphReadingRepository), { keep: true, ctx: { project, state, body } });
  gitGraphLoadRepositories(project, state).then(() => {
    const repositories = state.repositories as GgRepo[];
    if (!body.isConnected || !gitGraphStillActive(project)) return;
    if (!repositories.length) { gitGraphPaint(project, state, body); return; }
    if (!firstLoad) {
      // Only the repo list itself was stale — the currently selected repo's
      // own loaded graph is still valid, so just refresh the picker rather
      // than re-running the whole first-load sequence (preferences + graph)
      // and losing the user's place.
      state.repositories = pageDeps.gitGraphSortRepositories(repositories, state.repositoryDropdownOrder);
      // The rows' tags are positions among the tabs: with several repositories
      // shown, a changed list means loading again.
      if (gitGraphIsMulti(state) || (state.loadedKey && state.loadedKey.includes('\n'))) {
        gitGraphClearForSelection(state);
        void gitGraphLoadGraph(project, state, body, { reset: true });
        return;
      }
      gitGraphPaint(project, state, body);
      return;
    }
    const repo = repositories.find(r => r.path === state.selectedRepo) || repositories.find(r => !r.error) || repositories[0];
    // Reading RepoConfig/GlobalPrefs before the very first commit query (rather
    // than only after it, as every later reload still does below) is what
    // makes a stored branch selection/order/mute-rule correct on the tab's
    // first paint instead of only after a second, corrective reload.
    pageDeps.gitGraphLoadInitialPreferences(project, state, repo).then(() => {
      if (!body.isConnected || !gitGraphStillActive(project)) return;
      state.repositories = pageDeps.gitGraphSortRepositories(state.repositories, state.repositoryDropdownOrder);
      void gitGraphLoadGraph(project, state, body, { reset: true });
    });
  });
}

export function gitGraphSameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort();
  const sortedB = [...b].sort();
  return sortedA.every((v, i) => v === sortedB[i]);
}
