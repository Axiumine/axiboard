// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Git Graph" project tab: its per-project state, the window.api wrapper, the
// remembered UI prefs, the repositories shown and the slices (one repository's
// data in a History of several). Ported 1:1 from the first part of the legacy
// project-git-graph-view.js (names, signatures and behaviour unchanged).
//
// The History can show several repositories at once (git-repo-tabs: a
// checkbox on each tab). Then it is one merged table: each repository keeps
// its own slice of data (state.slices, keyed by path) and every row carries
// the repository it belongs to; a row's key is "<tag>:<hash>" (see
// gitGraphRepoKey in render.ts). With one repository shown, none of that
// exists: the state holds the repository's data itself, as always.
import type { GgApiResult, GgRepo, GgRow, GgSlice, GgState } from './types';
import {
  gitGraphBuildLayoutInput, gitGraphMergeSlices, gitGraphNamespaceRows, gitGraphPlainHash, gitGraphResolveLayoutFn, gitGraphSplitKey,
} from './render';
import { GG_INITIAL_LOAD, GG_LOAD_MORE, gitGraphComputeChildren } from './data-answers';
import { pageDeps } from './page-deps';
import { pageApi } from './shared/page-api';
import { present } from '../../../common/present';

export { GG_INITIAL_LOAD, GG_LOAD_MORE };

export interface GgSelection {
  primary: string | null;
  paths: string[];
}

/** Either place the data of a repository lives: the state itself, or its slice. */
export type GgView = GgState | GgSlice;

export const gitGraphTabState = new Map<string, GgState>();

/** The repositories shown and what was loaded of them. */
function historyDefaults() {
  return {
    repositories: null,
    // The primary repository: what the toolbar's actions, the settings drawer
    // and every single-repository code path use.
    selectedRepo: null,
    // Every repository shown, as paths; more than one makes it a merged History.
    selectedRepos: [],
    // path -> one repository's own data while several are shown (gitGraphNewSlice).
    slices: new Map(),
    // Rows each repository holds below the merge's frontier, for Load More's plan.
    multiHeld: null,
    multiLists: null,
    request: 0,
    detailsRequest: 0,
    error: '',
    loading: false,
    rows: [],           // merged Commit[]+pseudo-commits, render order
    layout: [],          // parallel lane assignments
    refs: null,
    remotes: [],
    skip: 0,
    hasMore: false,
    loadingMore: false,
    // The primary's staged files, for Commit Staged Changes, whether or not
    // the Uncommitted Changes row is shown.
    stagedCount: 0,
    // The repository moved while the History was not on screen.
    stale: false,
  } satisfies Partial<GgState>;
}

/** How the table is filtered and looks. */
function tableDefaults() {
  return {
    branchSelection: 'all',
    tagSelection: 'all',
    refSort: 'asc',
    showRemoteBranches: true,
    order: 'date',
    firstParentOnly: false,
    columns: { date: true, author: true, commit: true },
    columnWidths: {},
    muteMergeCommits: true,
    muteNonAncestors: false,
    dateFormat: 'date-time',
    dateType: 'author',
    graphStyle: 'rounded',
    uncommittedChangesStyle: 'openAtUncommitted',
    combineLocalAndRemote: true,
  } satisfies Partial<GgState>;
}

/** What is selected, open or being looked for. */
function openDefaults() {
  return {
    selectedHash: null,
    compareHash: null,
    // The commits ticked in the first column, for Compare (git-graph-compare.js).
    checkedHashes: new Set(),
    // The first column only shows after Enable Selection (the toolbar's "•••").
    selecting: false,
    detailsLocation: 'inline',
    detailsData: null,
    detailsLoading: false,
    detailsJustOpened: false,
    fileViewType: 'tree',
    collapsedFolders: new Set(),
    findOpen: false,
    findQuery: '',
    findCaseSensitive: false,
    findAlsoOpenDetails: false,
    findMatches: [],
    findIndex: -1,
    settingsOpen: false,
    settingsTab: 'repository',
    progress: null,
    keydownHandler: null,
  } satisfies Partial<GgState>;
}

/** What a repository's config and the app's preferences set, and the record's own data. */
function preferenceDefaults() {
  return {
    // Repository-scoped fields loaded from RepoConfig (git-graph-settings.js's
    // gitGraphApplyRepoConfigToState) once a repo's config is read.
    repoConfig: null,
    showTags: true,
    showStashesPref: true,
    showUncommittedChangesPref: true,
    includeReflogCommits: false,
    trustPromptShownFor: new Set(),
    // App-wide fields loaded from GlobalPrefs (gitGraphApplyGlobalPrefsToState).
    globalPrefs: null,
    graphColours: null,
    initialLoad: GG_INITIAL_LOAD,
    loadMore: GG_LOAD_MORE,
    loadMoreAutomatically: true,
    repositoryDropdownOrder: 'attachmentOrder',
    markdownRendering: true,
    referenceLabelAlignment: 'normal',
    globalFetchAvatars: false,
    autoCenterDetails: true,
    // Avatars and Code Review.
    avatarCache: new Map(),
    avatarPending: new Set(),
    codeReview: null,
    lastViewedFilePath: null,
    // The file open in the record, under the commit's text (gitGraphOpenFileIn).
    openFile: null,
    // Its viewer, taken out of the panel while the panel is drawn again (gitGraphKeepFileView).
    keptFileView: null,
  } satisfies Partial<GgState>;
}

export function gitGraphState(projectId: string): GgState {
  if (!gitGraphTabState.has(projectId)) {
    gitGraphTabState.set(projectId, { ...historyDefaults(), ...tableDefaults(), ...openDefaults(), ...preferenceDefaults() });
  }
  return present(gitGraphTabState.get(projectId), 'Git Graph state');
}

// --- window.api wrapper: degrades gracefully if the preload bridge doesn't expose a given call yet ---

export function gitGraphApi(name: string, ...args: unknown[]): Promise<GgApiResult> {
  const api = pageApi();
  if (!api || !isApiCall(api[name])) {
    return Promise.resolve({ error: `${name} is not available yet` });
  }
  return api[name](...args);
}

/** A member of window.api as this view calls it: by name, answering with the fields of GgApiResult. */
const isApiCall = (member: unknown): member is (...args: unknown[]) => Promise<GgApiResult> => typeof member === 'function';

// --- Per-viewer ephemeral UI-state persistence: localStorage, not server-side
// — resets are acceptable, matching the existing tab-memory idiom. ---

export function gitGraphUiKey(projectId: string): string { return `gitGraph.ui.${projectId}`; }

/** What gitGraphSaveUiPrefs remembers of a project's tab. */
export interface GgUiPrefs {
  selectedRepo?: string | null;
  selectedRepos?: unknown;
  columns?: Record<string, boolean>;
  columnWidths?: Record<string, number>;
  branchSelection?: string | string[];
  tagSelection?: string | string[];
  refSort?: string;
  showRemoteBranches?: boolean;
  order?: string;
  findOpen?: boolean;
}

export function gitGraphLoadUiPrefs(projectId: string): GgUiPrefs {
  try {
    const raw = localStorage.getItem(gitGraphUiKey(projectId));
    return raw ? JSON.parse(raw) : {};
  } catch { return {}; }
}

export function gitGraphSaveUiPrefs(projectId: string, state: GgState): void {
  try {
    localStorage.setItem(gitGraphUiKey(projectId), JSON.stringify({
      selectedRepo: state.selectedRepo,
      selectedRepos: state.selectedRepos,
      columns: state.columns,
      columnWidths: state.columnWidths,
      branchSelection: state.branchSelection,
      tagSelection: state.tagSelection,
      refSort: state.refSort,
      showRemoteBranches: state.showRemoteBranches,
      order: state.order,
      findOpen: state.findOpen,
    }));
  } catch { /* private-browsing / disabled storage: ephemeral state only */ }
}

// --- The repositories shown ---

/** The selection ({ primary, paths }) made valid for the repositories listed (repo-tabs.ts's). */
export function gitGraphSelection(state: GgState): GgSelection {
  const repos = state.repositories || [];
  return pageDeps.gitRepoSelectionOf(state, repos);
}

/** The repositories the History shows, in the order of its tabs: the selected ones that are Git repositories, or else the primary alone. */
export function gitGraphShownRepos(state: GgState): GgRepo[] {
  const repos = state.repositories || [];
  const selection = gitGraphSelection(state);
  const shown = repos.filter(r => selection.paths.includes(r.path) && r.git !== false);
  if (shown.length > 1) return shown;
  const primary = repos.find(r => r.path === state.selectedRepo) || repos.find(r => r.path === selection.primary) || repos[0];
  return primary ? [primary] : [];
}

/** True while several repositories are shown as one History. */
export function gitGraphIsMulti(state: GgState): boolean {
  return gitGraphShownRepos(state).length > 1;
}

/** What the table says when it has no row: the selection reaches no commit, or there is none yet. */
export function gitGraphNoRowsText(state: GgState): string {
  const views: GgView[] = gitGraphIsMulti(state) ? [...state.slices.values()] : [state];
  return views.some(view => view.refs?.heads?.length) ? 'No commits in the selected branches and tags.' : 'No commits yet.';
}

/** What the shown repositories are, as a string: a History loaded for another selection has to be loaded again. */
export function gitGraphSelectionKey(state: GgState): string {
  return gitGraphShownRepos(state).map(r => r.path).join('\n');
}

/** What was read of the repository shown before, and what was open or ticked on its rows. */
export function gitGraphForgetRepository(state: GgState): void {
  state.checkedHashes.clear();
  Object.assign(state, {
    rows: [], layout: [], rawCommits: [], refs: null, remotes: [], stashes: [], uncommitted: null, stagedCount: 0,
    headHash: null, headBranchName: null, repoConfig: null, hasMore: false, skip: 0, childrenByHash: new Map<string, never>(),
    selectedHash: null, compareHash: null, detailsData: null, openFile: null, codeReview: null, lastViewedFilePath: null,
    findMatches: [], findIndex: -1,
    // A record still being read is of what was shown: its answer is dropped.
    detailsRequest: state.detailsRequest + 1,
  });
}

/**
 * The History is about to be read for the repositories shown. With others than
 * the last time, nothing it holds is theirs: it goes at once, so that no row,
 * branch or menu of one repository stays under another's name while git answers.
 */
export function gitGraphTakeSelection(state: GgState): void {
  const key = gitGraphSelectionKey(state);
  if (state.loadedKey && state.loadedKey !== key) gitGraphForgetRepository(state);
  state.loadedKey = key;
}

/** `then`, unless the History has been read for other repositories since `path` was asked about. */
export function gitGraphWhileShown<T>(state: GgState, path: string, then: (answer: T) => void): (answer: T) => void {
  return (answer) => { if (state.loadedKey === path) then(answer); };
}

/** What the History calls a repository: its tab's label ("project" for the project folder), else its folder's name. */
export function gitGraphRepoName(state: GgState, path: string): string {
  const repo = (state.repositories || []).find(r => r.path === path);
  return (repo && repo.label) || pageDeps.pathBasename(path) || path;
}

/** "r<index>": the repository's position among the tabs, which names its rows (gitGraphRepoKey). */
export function gitGraphRepoTag(state: GgState, path: string): string | null {
  const index = (state.repositories || []).findIndex(r => r.path === path);
  return index < 0 ? null : `r${index}`;
}

export function gitGraphRepoByTag(state: GgState, tag: string | null | undefined): GgRepo | null {
  const match = /^r(\d+)$/.exec(tag || '');
  return match ? (state.repositories || [])[Number(match[1])] || null : null;
}

export function gitGraphPrimaryRepo(state: GgState): GgRepo | null {
  return (state.repositories || []).find(r => r.path === state.selectedRepo) || null;
}

/** The repository a row belongs to: the one its key names with several shown, the primary otherwise. */
export function gitGraphRowRepo(state: GgState, key: string): GgRepo | null {
  const { tag } = gitGraphSplitKey(key);
  return (tag && gitGraphRepoByTag(state, tag)) || gitGraphPrimaryRepo(state);
}

/**
 * The object holding the data of a row's repository (refs, stashes, remotes,
 * repoConfig, headHash, branchSelection, …): its slice when the row is of a
 * History of several repositories, the state itself otherwise. Both have the
 * same field names, so what reads them does not care which it got.
 */
export function gitGraphRowView(state: GgState, key: string): GgView {
  const { tag } = gitGraphSplitKey(key);
  if (!tag) return state;
  const repo = gitGraphRepoByTag(state, tag);
  return (repo && state.slices && state.slices.get(repo.path)) || state;
}

/** The same for a repository by its path. */
export function gitGraphViewByPath(state: GgState, path: string): GgView {
  const slice = state.slices && state.slices.get(path);
  return slice && gitGraphIsMulti(state) ? slice : state;
}

/** The repository the open record (commit or comparison) belongs to. */
export function gitGraphDetailsRepo(state: GgState): GgRepo | null {
  const path = state.detailsData && state.detailsData.repoPath;
  return (path && (state.repositories || []).find(r => r.path === path)) || gitGraphPrimaryRepo(state);
}

export function gitGraphDetailsRepoPath(state: GgState): string | null {
  const repo = gitGraphDetailsRepo(state);
  return repo ? repo.path : state.selectedRepo;
}

export function gitGraphDetailsView(state: GgState): GgView {
  return gitGraphViewByPath(state, String(gitGraphDetailsRepoPath(state)));
}

/** Whether ticked or named commits are of different repositories. */
export function gitGraphMixedRepos(keys: string[] | null | undefined): boolean {
  return new Set((keys || []).map(key => gitGraphSplitKey(key).tag)).size > 1;
}

// --- What the table and its menus read ---

/** Whether `hash` is the commit whose record is open (a comparison is not one commit's record). */
export function gitGraphIsOpenRecord(state: GgState, hash: string): boolean {
  const data = state.detailsData;
  return !!(data && data.mode === 'single' && data.hash === hash);
}

/** The ticks, as none while a History has not made them. */
const ticksOf = (state: { checkedHashes?: ReadonlySet<string> }): Iterable<string> => state.checkedHashes || [];

/** The rows, as none while a History has none. */
const rowsOf = (state: { rows?: readonly GgRow[] }): readonly GgRow[] => state.rows || [];

/** The ticked commits that are still loaded. */
export function gitGraphCheckedCount(state: GgState): number {
  return pageDeps.gitGraphCompareOrder(state.rows, ticksOf(state)).length;
}

/** The commit a two-commit comparison starts from: the open one, or else the
 * only one ticked. Null when there is none. */
export function gitGraphCompareBase(state: GgState): { hash: string; label: string } | null {
  let hash = state.selectedHash;
  if (!hash) {
    const ticked = pageDeps.gitGraphCompareOrder(state.rows, ticksOf(state));
    const only = ticked.length === 1 ? ticked.at(0) : undefined;
    if (only === undefined) return null;
    hash = only;
  }
  if (gitGraphPlainHash(hash) === '#uncommitted') return { hash, label: 'Uncommitted Changes' };
  const row = rowsOf(state).find(r => r.hash === hash);
  return { hash, label: (row && row.shortHash) || gitGraphPlainHash(hash).slice(0, 8) };
}

// --- Layout / row assembly ---

/** Whether any repository has a slice of its own (a state that has none may lack the map). */
const hasSlices = (slices: ReadonlyMap<string, GgSlice> | undefined): boolean => !!slices?.size;

export function gitGraphMergedRows(state: GgState): GgRow[] {
  return gitGraphBuildLayoutInput(state.rawCommits || [], state.stashes || [], state.uncommitted, state.headHash);
}

/** The rows of the repositories shown, merged into one list (gitGraphMergeSlices), in the order of the tabs. */
export function gitGraphMultiRows(state: GgState) {
  const slices = gitGraphShownRepos(state).map(repo => state.slices.get(repo.path)).filter(slice => slice !== undefined);
  for (const slice of slices) slice.tag = gitGraphRepoTag(state, slice.path);
  return { slices, merged: gitGraphMergeSlices(slices, state.order) };
}

export function gitGraphRecomputeLayout(state: GgState): void {
  if (gitGraphIsMulti(state) && hasSlices(state.slices)) {
    // Each repository's lanes side by side: the layout reads only hashes and parents, which are keys here.
    const { slices, merged } = gitGraphMultiRows(state);
    state.rows = merged.rows;
    state.multiHeld = merged.held;
    state.multiLists = merged.lists;
    state.hasMore = merged.hasMore;
    state.childrenByHash = gitGraphComputeChildren(slices.flatMap(slice => gitGraphNamespaceRows(slice.rawCommits, String(slice.tag), slice.path)));
  } else {
    state.rows = gitGraphMergedRows(state);
  }
  const layoutFn = gitGraphResolveLayoutFn();
  state.layout = layoutFn(state.rows, state.order, { firstParentOnly: state.firstParentOnly });
}

// --- Slices: one repository's data in a History of several ---

// What every repository of the History keeps for itself (the primary's are
// the state's own fields too: they move between the two, see gitGraphAdoptPrimary).
export const GG_SLICE_SETTINGS = ['branchSelection', 'tagSelection', 'showTags', 'showStashesPref', 'showUncommittedChangesPref', 'includeReflogCommits'] as const;

export function gitGraphNewSlice(path: string): GgSlice {
  return {
    path, tag: null,
    rawCommits: [], refs: null, stashes: [], uncommitted: null, stagedCount: 0, headHash: null, headBranchName: null,
    remotes: [], repoConfig: null, configLoaded: false,
    branchSelection: 'all', tagSelection: 'all', showTags: true, showStashesPref: true, showUncommittedChangesPref: true, includeReflogCommits: false,
    hasMore: false, error: '', request: 0,
  };
}

/** The primary's settings, as the state holds them, onto its slice (or the other way round). */
export function gitGraphCopySettings(from: GgView, to: GgView): void {
  for (const field of GG_SLICE_SETTINGS) Reflect.set(to, field, from[field]);
}

/** The slices for the repositories shown: made for the new ones, dropped for those no longer shown, tagged for where the tabs are now. */
export function gitGraphSyncSlices(state: GgState, repos: GgRepo[]): void {
  if (!state.slices) state.slices = new Map();
  const paths = new Set(repos.map(r => r.path));
  for (const path of [...state.slices.keys()]) if (!paths.has(path)) state.slices.delete(path);
  for (const repo of repos) {
    let slice = state.slices.get(repo.path);
    if (!slice) {
      slice = gitGraphNewSlice(repo.path);
      state.slices.set(repo.path, slice);
      // The primary's config is the one the state already holds, when it holds one.
      if (repo.path === state.selectedRepo && state.repoConfig) { slice.repoConfig = state.repoConfig; slice.configLoaded = true; }
    }
    slice.tag = gitGraphRepoTag(state, repo.path);
    if (repo.path === state.selectedRepo) gitGraphCopySettings(state, slice);
  }
}

/** A repository becomes the primary: the state takes its settings and data, as the state holds the primary's. */
export function gitGraphAdoptPrimary(state: GgState): void {
  const slice = state.slices && state.slices.get(String(state.selectedRepo));
  if (!slice) return;
  gitGraphCopySettings(slice, state);
  gitGraphMirrorPrimary(state);
}

/** The primary's data from its slice onto the state, for what reads the state's own fields (the settings drawer, Fetch). */
export function gitGraphMirrorPrimary(state: GgState): void {
  const slice = state.slices && state.slices.get(String(state.selectedRepo));
  if (!slice) return;
  if (slice.repoConfig) state.repoConfig = slice.repoConfig;
  if (slice.refs) state.refs = slice.refs;
  state.remotes = slice.remotes || [];
  state.stashes = slice.stashes;
  state.uncommitted = slice.uncommitted;
  state.stagedCount = slice.stagedCount || 0;
  state.headHash = slice.headHash;
  state.headBranchName = slice.headBranchName;
  state.rawCommits = slice.rawCommits;
}
