// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// repo-selection.js — which repositories of a project the Git tab shows.
//
// History, Pull Requests and Worktrees show one repository or several at
// once. The selection is { primary, paths }: the paths shown, in the
// project's order, and the primary one, the repository last picked by its
// name. The views that work on one repository only (Changes, Actions, and
// the toolbar actions of History) use the primary.
//
// With several repositories shown, their lists (commits, pull requests) are
// merged into one: mergeRepoLists keeps each repository's own order and
// stops where a repository that has more to load runs out, so nothing older
// than what is loaded everywhere is shown out of place; repoPagePlan says
// which repositories to ask for more.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
export type RepoSelection = { primary: string | null; paths: string[] };
export type RepoList<T> = { key: string; items: readonly T[]; hasMore?: boolean };
export type RepoMerge<T> = { merged: { key: string; item: T }[]; held: Record<string, number>; hasMore: boolean };
type RepoEntry<T> = { key: string; items: readonly T[]; hasMore: boolean; at: number };

const unique = (list: readonly unknown[] | null | undefined): string[] => [...new Set((list || []).filter((p): p is string => typeof p === 'string' && !!p))];

/**
 * The selection made valid for the repositories there are: unknown paths
 * dropped, the project's order kept, a primary among the paths, and at
 * least one path while there is a repository.
 */
function normalizeRepoSelection(available: readonly string[], selection?: Partial<RepoSelection> | null): RepoSelection {
  const repos = unique(available);
  const first = repos.at(0);
  if (first === undefined) return { primary: null, paths: [] };
  const wanted = new Set(unique(selection && selection.paths));
  let primary: string | null | undefined = selection && selection.primary;
  if (primary && repos.includes(primary)) wanted.add(primary);
  const kept = repos.filter((p) => wanted.has(p));
  const paths = kept.length ? kept : [first];
  const [top = first] = paths;
  if (!primary || !paths.includes(primary)) primary = top;
  return { primary, paths };
}

/** Only this repository, as a click on its name does. */
function selectOnlyRepo(path: string): RepoSelection {
  return { primary: path, paths: [path] };
}

/**
 * This repository added to the ones shown, or taken away: the last one
 * shown stays, and taking the primary away makes the first one left primary.
 */
function toggleRepoInSelection(selection: Partial<RepoSelection> | null | undefined, path: string, available?: readonly string[]): RepoSelection {
  const paths = unique(selection && selection.paths);
  const primary: string | null | undefined = selection && selection.primary;
  if (paths.includes(path)) {
    if (paths.length <= 1) return { primary: primary || path, paths };
    const rest = paths.filter((p) => p !== path);
    // The primary stays while it is still shown, else the first one left is it.
    return { primary: rest.reduce<string | null>((kept, p) => (kept === null || p === primary ? p : kept), null), paths: rest };
  }
  const added = [...paths, path];
  const order = unique(available);
  const sorted = order.length ? [...order.filter((p) => added.includes(p)), ...added.filter((p) => !order.includes(p))] : added;
  return { primary: primary || path, paths: sorted };
}

function isMultiRepo(selection?: Partial<RepoSelection> | null): boolean {
  return !!(selection && Array.isArray(selection.paths) && selection.paths.length > 1);
}

/**
 * The selection a view takes when another view hands it its repository:
 * the target's own selection when it already shows that repository, with
 * it as primary, otherwise that repository alone.
 */
function carryRepoSelection(target: Partial<RepoSelection> | null | undefined, primary: string | null | undefined): RepoSelection {
  if (!primary) return target ? { primary: target.primary || null, paths: unique(target.paths) } : { primary: null, paths: [] };
  const paths = unique(target && target.paths);
  if (paths.includes(primary)) return { primary, paths };
  return { primary, paths: [primary] };
}

/** A list as it is given to be merged: with no items yet, too. */
type GivenList<T> = { key: string; items?: readonly T[] | null | undefined; hasMore?: boolean };

/**
 * The head that goes into the merge next: of the highest rank, the earlier list's on a tie. Null when none may: every
 * list is used up, or one that is has more to load.
 */
function nextHead<T>(entries: RepoEntry<T>[], rank: (item: T, key: string) => number): { entry: RepoEntry<T>; item: T } | null {
  let best: { entry: RepoEntry<T>; item: T } | null = null;
  let bestRank = -Infinity;
  for (const entry of entries) {
    if (entry.at >= entry.items.length) {
      if (entry.hasMore) return null;
      continue;
    }
    // The list's head: a slice, so that an item that is itself undefined counts too.
    for (const item of entry.items.slice(entry.at, entry.at + 1)) {
      const value = rank(item, entry.key);
      if (!best || value > bestRank) {
        best = { entry, item };
        bestRank = value;
      }
    }
  }
  return best;
}

/**
 * One list out of several, each already in its own order (newest first):
 * at every step the head with the highest rank goes next (the earlier list
 * on a tie), and no list is ever reordered. A list that has more to load
 * and is used up stops the merge, as what it has not loaded yet could come
 * before anything left in the others.
 *
 * lists: [{ key, items, hasMore }]; rankOf(item, key) → number.
 * Returns { merged: [{ key, item }], held: { key: items not shown }, hasMore }.
 */
function mergeRepoLists<T>(lists: readonly GivenList<T>[] | null | undefined, rankOf: (item: T, key: string) => unknown): RepoMerge<T> {
  const entries: RepoEntry<T>[] = (lists || []).map((list) => ({ key: list.key, items: list.items || [], hasMore: !!list.hasMore, at: 0 }));
  const merged: { key: string; item: T }[] = [];
  const rank = (item: T, key: string): number => {
    const value = Number(rankOf(item, key));
    return Number.isFinite(value) || value === Infinity ? value : -Infinity;
  };
  for (let best = nextHead(entries, rank); best; best = nextHead(entries, rank)) {
    merged.push({ key: best.entry.key, item: best.item });
    best.entry.at++;
  }
  const held: Record<string, number> = {};
  for (const entry of entries) held[entry.key] = entry.items.length - entry.at;
  const hasMore = entries.some((entry) => entry.hasMore || entry.at < entry.items.length);
  return { merged, held, hasMore };
}

/**
 * The lists to load more of, for a "Load more": those that have more and
 * hold fewer than `want` items not shown yet. The list that stopped the
 * merge holds none, so every Load more moves the merge on.
 */
function repoPagePlan(lists: readonly { key: string; hasMore?: boolean }[] | null | undefined, held: Record<string, number> | null | undefined, want?: number): string[] {
  const need = Math.max(1, Number(want) || 1);
  return (lists || []).filter((list) => list.hasMore && ((held && held[list.key]) || 0) < need).map((list) => list.key);
}

export { normalizeRepoSelection, selectOnlyRepo, toggleRepoInSelection, isMultiRepo, carryRepoSelection, mergeRepoLists, repoPagePlan };
