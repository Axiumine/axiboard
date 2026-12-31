// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Git Graph's loaders ask for and what they make of the answers: the load sizes, the queries, and
// an answer put on the tab's state or on a repository's slice. Pure: what calls window.api or paints is
// data.ts, which re-exports what other modules use of this.
import { isList } from '../../../common/unknown-values';
import type { GgApiResult, GgProject, GgRepo, GgRow, GgSlice, GgState, GgUiPrefs } from './types';

export const GG_INITIAL_LOAD = 300;
export const GG_LOAD_MORE = 100;

/** A project as the repository list reads it (project.root is the project's own folder). */
export type GgRepoListProject = GgProject & { root?: string | null };

/** What the loaders take: reset (from the first commit), keepScroll (a quiet reload). */
export interface GgLoadOpts {
  reset?: boolean;
  keepScroll?: boolean;
  preserveScroll?: boolean;
}

/** One repository's answer, with which request it is. */
export interface GgSliceAnswer {
  slice: GgSlice;
  request: number;
  result: GgApiResult;
}

/** A list that may not be there yet, as none. */
const listOf = <T>(list: readonly T[] | null | undefined): readonly T[] => list || [];

export function gitGraphRepoList(project: GgRepoListProject): GgRepo[] {
  const seen = new Set<string>();
  const list: GgRepo[] = [];
  for (const path of [project.root, ...(project.folders || []).map((f) => f.path)]) {
    if (path && !seen.has(path)) {
      seen.add(path);
      list.push({ path });
    }
  }
  return list;
}

/** hash -> [{hash, parents}] for every commit that names it as a parent (git-graph-menus.js's Drop… visibility rule needs this; git log alone only gives parents, never children). */
export function gitGraphComputeChildren(rawCommits: GgRow[] | null | undefined): Map<string, { hash: string; parents: string[] }[]> {
  const map = new Map<string, { hash: string; parents: string[] }[]>();
  for (const commit of rawCommits || []) {
    const parents = commit.parents || [];
    for (const parentHash of parents) map.set(parentHash, [...(map.get(parentHash) || []), { hash: commit.hash, parents }]);
  }
  return map;
}

/** The repository a History is read for: the selected one, else the first that could be read, else the first. */
export function gitGraphRepoToRead(repositories: readonly GgRepo[], selected: string | null): GgRepo | undefined {
  return repositories.find((r) => r.path === selected) || repositories.find((r) => !r.error) || repositories[0];
}

/** One more page for a commit asked for that is not loaded yet, five at most; false when there is none to ask. */
export function gitGraphTakesAnotherPage(state: GgState): boolean {
  if (!state.hasMore || state.loadingMore) return false;
  state.focusTries = (state.focusTries || 0) + 1;
  return state.focusTries <= 5;
}

// --- What is asked ---

function gitGraphLoadLimit(state: GgState, reset: boolean, quiet: boolean): number {
  if (quiet) return Math.min(5000, Math.max(state.initialLoad || GG_INITIAL_LOAD, listOf(state.rawCommits).length));
  return reset ? state.initialLoad || GG_INITIAL_LOAD : state.loadMore || GG_LOAD_MORE;
}

/** How one repository is about to be read: a fresh load empties the state, a quiet one keeps its rows. */
export function gitGraphBeginLoad(state: GgState, reset: boolean, keepScroll: boolean): { quiet: boolean; limit: number } {
  // A quiet reload (the working tree changed under an open graph) keeps the
  // rows on screen until the new ones arrive and reloads as many as were
  // loaded, so the table neither blanks nor jumps.
  const quiet = reset && keepScroll && listOf(state.rawCommits).length > 0;
  if (reset && !quiet) {
    state.skip = 0;
    state.rawCommits = [];
  }
  return { quiet, limit: gitGraphLoadLimit(state, reset, quiet) };
}

/** What one repository shown alone is asked for. */
export function gitGraphLoadQuery(state: GgState, { reset, quiet, limit }: { reset: boolean; quiet: boolean; limit: number }): Record<string, unknown> {
  return {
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
  };
}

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

/** Commits asked for each repository the first time: enough that together they fill the table, at least 100 each. */
export function gitGraphPerRepoLimit(state: GgState, count: number): number {
  return Math.max(100, Math.ceil((state.initialLoad || GG_INITIAL_LOAD) / Math.max(1, count)));
}

// --- What is answered ---

/** The working tree's row is left out only when its setting says so. */
const isShown = (pref: boolean | undefined): boolean => pref !== false;

function gitGraphTakeHead(target: GgState | GgSlice, rawCommits: readonly GgRow[]): void {
  const head = rawCommits.find((c) => c.isHead)?.hash;
  if (head) target.headHash = head;
  target.headBranchName = target.refs?.heads?.find((h) => h.isHead)?.name || null;
}

/** An answer's commits, refs, stashes, working tree and HEAD onto the state or a slice; gives the commits now held. */
function gitGraphTakeAnswer(target: GgState | GgSlice, result: GgApiResult, reset: boolean): GgRow[] {
  const incoming = result.commits || [];
  const rawCommits = reset ? incoming : [...listOf(target.rawCommits), ...incoming];
  target.rawCommits = rawCommits;
  if (result.refs) target.refs = result.refs;
  target.stashes = result.stashes || [];
  target.uncommitted = isShown(target.showUncommittedChangesPref) ? result.uncommitted || null : null;
  target.stagedCount = result.uncommitted?.stagedCount || 0;
  gitGraphTakeHead(target, rawCommits);
  return rawCommits;
}

/** The answer of a repository shown alone onto the state. */
export function gitGraphTakeGraph(state: GgState, result: GgApiResult, reset: boolean): void {
  const rawCommits = gitGraphTakeAnswer(state, result, reset);
  state.childrenByHash = gitGraphComputeChildren(rawCommits);
  state.hasMore = !!result.hasMore;
  state.skip = rawCommits.length;
}

/** An answer onto its slice. False when a newer request of that repository has been made since (this one is stale). */
export function gitGraphApplySliceResult(slice: GgSlice, request: number, result: GgApiResult | null | undefined, reset: boolean): boolean {
  if (request !== slice.request) return false;
  if (!result || !result.ok) {
    slice.error = result?.error || 'Could not load the commit graph.';
    return true;
  }
  slice.error = '';
  gitGraphTakeAnswer(slice, result, reset);
  slice.hasMore = !!result.hasMore;
  return true;
}

// --- The tab's state, on its own ---

function rememberedRepos(state: GgState, prefs: GgUiPrefs): unknown[] {
  if (listOf(state.selectedRepos).length) return state.selectedRepos;
  return isList(prefs.selectedRepos) ? prefs.selectedRepos : [];
}

function gitGraphTakeFilterPrefs(state: GgState, prefs: GgUiPrefs): void {
  Object.assign(state, {
    branchSelection: prefs.branchSelection || state.branchSelection,
    tagSelection: prefs.tagSelection || state.tagSelection,
    refSort: prefs.refSort || state.refSort,
    showRemoteBranches: prefs.showRemoteBranches !== undefined ? prefs.showRemoteBranches : state.showRemoteBranches,
    order: prefs.order || state.order,
  });
}

/** What was remembered of the tab (localStorage) onto its state. */
export function gitGraphTakeUiPrefs(state: GgState, prefs: GgUiPrefs): void {
  Object.assign(state, {
    selectedRepo: state.selectedRepo || prefs.selectedRepo || null,
    selectedRepos: rememberedRepos(state, prefs),
    columns: prefs.columns || state.columns,
    columnWidths: prefs.columnWidths || state.columnWidths,
  });
  gitGraphTakeFilterPrefs(state, prefs);
}

/**
 * The repository shown before is not the one now shown: its HEAD, refs and commits go
 * (a load keeps the HEAD it had when none of the new commits is HEAD, and a
 * repository just made has no commit yet).
 */
export function gitGraphForgetHistory(state: GgState): void {
  state.headHash = null;
  state.headBranchName = null;
  state.rawCommits = [];
  state.refs = null;
  state.stashes = [];
  state.uncommitted = null;
  delete state.loadedKey;
  state.repositories = null;
}

/** The order of a sort with no comparator: by UTF-16 code unit. */
const byCodeUnit = (x: string, y: string): number => Number(x > y) - Number(x < y);

export function gitGraphSameStringSet(a: string[], b: string[]): boolean {
  if (a.length !== b.length) return false;
  const sortedA = [...a].sort(byCodeUnit);
  const sortedB = [...b].sort(byCodeUnit);
  return sortedA.every((v, i) => v === sortedB[i]);
}
