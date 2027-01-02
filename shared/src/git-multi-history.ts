// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Git Graph of several repositories at once (the desktop's gitGraphMultiRows): each repository's rows, namespaced
// so the same commit or the Uncommitted Changes of two repositories never collide, merged into one list newest first,
// and the paging of it. The view asks get-project-git-graph once per folder (the computer's API is per folder).
//
// With one repository nothing is namespaced and the rows are the ones it sent.
//
// Shared with the phone app and Axiboard Server: no DOM, no Node.
import { buildLayoutInput, type HistoryRow } from './git-history';
import type { GraphData } from './remote/dto-git';
import { mergeRepoLists, repoPagePlan } from './repo-selection';
import { textOf } from './text-of';

/** The commits one folder is asked for first, and each time Load more asks for more of it. */
const PAGE = 300;
const MORE = 100;
/** The most the computer sends at once, per folder. */
const MAX_COMMITS = 5000;
/** With several folders each is asked for a share of PAGE, but never fewer than this. */
const MIN_PER_FOLDER = 100;

/** How many commits each folder is asked for first: all of `page` for one, a share of it for several. */
function initialLimit(folders: number, page = PAGE): number {
  return folders <= 1 ? page : Math.max(MIN_PER_FOLDER, Math.ceil(page / folders));
}

/** A row of the merged list: `hash` is namespaced with several folders, `sha` is git's; `folder` is where it comes from. */
type RepoRow = HistoryRow & { folder: string; sha: string };

/** One folder of the merged history: its answer so far, and how many commits it was asked for. */
type Slice = { folder: string; data: GraphData | undefined; limit: number };

const TAG = /^(r\d+):/;

/** `r1:abc123`: a hash under its folder's tag; without a tag (one folder) the hash itself. */
function repoKey(tag: string | null, sha: string): string {
  return tag ? `${tag}:${sha}` : sha;
}

/** A key back into its tag and git's hash. A plain hash (or '#uncommitted') has no tag. */
function splitKey(key: string): { tag: string | null; sha: string } {
  const match = TAG.exec(key);
  return match ? { tag: textOf(match[1]), sha: key.slice(match[0].length) } : { tag: null, sha: key };
}

/** The tag of the folder at `index` of `count`: none for a single folder. */
function sliceTag(index: number, count: number): string | null {
  return count > 1 ? `r${index}` : null;
}

/** Whether the folder has more to load: it says so and was not asked for the most there is. */
function sliceHasMore(slice: Slice): boolean {
  return !!slice.data && !slice.data.error && slice.data.hasMore && slice.limit < MAX_COMMITS;
}

/** The folder's rows as the desktop lays them out (commits, stashes, uncommitted on top), under its tag. */
function sliceRows(slice: Slice, tag: string | null): RepoRow[] {
  const data = slice.data;
  if (!data || data.error) return [];
  const headHash = data.commits.find((commit) => commit.isHead)?.hash || null;
  return buildLayoutInput(data.commits, data.stashes, data.uncommitted, headHash).map((row) => ({
    ...row,
    sha: row.hash,
    folder: slice.folder,
    hash: repoKey(tag, row.hash),
    parents: row.parents.map((parent) => repoKey(tag, parent)),
  }));
}

const timeOf = (row: { commitDate?: string; authorDate?: string }): number => new Date(row.commitDate || row.authorDate || 0).getTime();

/** What the merge ranks a row by, the highest first: the Uncommitted Changes above everything, then the commit date. */
function rankOf(row: Pick<HistoryRow, 'kind' | 'commitDate' | 'authorDate'>): number {
  return row.kind === 'uncommitted' ? Infinity : timeOf(row);
}

type Merged = { rows: RepoRow[]; hasMore: boolean; held: Record<string, number> };

/**
 * The slices' rows as one list, newest first; each folder keeps its own order. The list stops where a folder that has
 * more to load runs out (what it has not loaded could come before anything left in the others): `held` says how many
 * rows of each folder wait below, `hasMore` whether anything is left to load or show.
 */
function mergeSlices(slices: readonly Slice[]): Merged {
  if (slices.length === 1) return { rows: slices.flatMap((slice) => sliceRows(slice, null)), hasMore: slices.some(sliceHasMore), held: Object.fromEntries(slices.map((slice) => [slice.folder, 0])) };
  const lists = slices.map((slice, index) => ({ key: slice.folder, items: sliceRows(slice, sliceTag(index, slices.length)), hasMore: sliceHasMore(slice) }));
  const { merged, held, hasMore } = mergeRepoLists(lists, (row) => rankOf(row));
  return { rows: merged.map((entry) => entry.item), hasMore, held };
}

/** The folders to ask for more commits: those with more that hold fewer than `want` rows not shown yet. */
function morePlan(slices: readonly Slice[], held: Record<string, number>, want = MORE): string[] {
  if (slices.length === 1) return slices.filter(sliceHasMore).map((slice) => slice.folder);
  const lists = slices.map((slice) => ({ key: slice.folder, hasMore: sliceHasMore(slice) }));
  return repoPagePlan(lists, held, want);
}

/** The limits after a Load more for the `plan` folders. */
function grownLimits(limits: Record<string, number>, plan: readonly string[], initial: number, step = MORE): Record<string, number> {
  const next = { ...limits };
  for (const folder of plan) next[folder] = Math.min(MAX_COMMITS, (limits[folder] ?? initial) + step);
  return next;
}

/** A row as git and the computer know it: git's hash, and its parents' (what every request to the computer takes). */
function plainRow<T extends RepoRow>(row: T): T {
  return { ...row, hash: row.sha, parents: row.parents.map((parent) => splitKey(parent).sha) };
}

/** The folder every one of these rows belongs to, or null when they are from several (or there are none). */
function commonFolder(rows: readonly { folder: string }[]): string | null {
  const first = rows.at(0);
  return first && rows.every((row) => row.folder === first.folder) ? first.folder : null;
}

/** What the actions of a folder's rows are made with: its HEAD, its branches with what they track, the remotes' and the tags. */
type SliceInfo = {
  headHash: string | null;
  currentBranch: string | null;
  upstreams: Record<string, string | null>;
  remoteBranches: readonly { remote: string; name: string }[];
  tags: readonly string[];
};

/** The commit, or the branch, that is checked out. */
const checkedOut = <T extends { isHead?: boolean }>(all: readonly T[] | undefined): T | undefined => all?.find((one) => one.isHead);

const NO_REFS: Required<NonNullable<GraphData['refs']>> = { heads: [], remotes: [], tags: [] };

/** What a folder's answer says of its branches. */
function sliceInfo(data: GraphData | undefined): SliceInfo {
  const { heads, remotes, tags } = { ...NO_REFS, ...data?.refs };
  return {
    headHash: checkedOut(data?.commits)?.hash || null,
    currentBranch: checkedOut(heads)?.name || null,
    upstreams: Object.fromEntries(heads.map((head) => [head.name, head.upstream])),
    remoteBranches: remotes,
    tags: tags.map((tag) => tag.name),
  };
}

export type { RepoRow, Slice, SliceInfo, Merged };

export { PAGE, MORE, MAX_COMMITS, initialLimit, repoKey, splitKey, sliceTag, sliceHasMore, sliceRows, rankOf, mergeSlices, morePlan, grownLimits, plainRow, commonFolder, sliceInfo };
