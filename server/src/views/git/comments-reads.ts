// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diffs the comments of some files are looked for in: both sides of what is not committed, and that of the branch.
// A side is null where the file has no change or no diff can be given, undefined where it is not asked for. A file that
// Git says was renamed is read under its new name.
import type { CommentSide, SideDiffs } from '@axiboard/shared/diff-comment-anchor';
import { renamed, type Change } from '@axiboard/shared/diff-comment-list';
import { parseUnifiedDiff, type ParsedDiff } from '@axiboard/shared/git-diff-model';
import { stagingSections } from '@axiboard/shared/git-staging';
import { isFolderEntry } from '@axiboard/shared/git-tree';
import type { Change as FileChange } from '@axiboard/shared/remote/dto-git';
import type { Link } from '../../link/link';
import { useLoaded, type Loaded } from '../../ui/hooks';
import { useFolderChanges } from './repos';
import { useSlowLook } from './slow-look';

export interface ReadAt {
  /** The project's id, scoped to Mercurial when its views are on it. */
  readonly id: string;
  /** The repository's folder. */
  readonly repo: string;
}

/** A file with a comment, and the diff it was written on. */
export interface CommentedFile {
  readonly path: string;
  readonly from?: string | undefined;
  readonly where: CommentSide;
}

export interface FileSides {
  /** By the name each file has now. */
  readonly files: Readonly<Record<string, SideDiffs>>;
  /** What has a change in the repository, and on its branch: they tell what a comment's file is called now. */
  readonly own: readonly Change[];
  readonly branch: readonly Change[];
}

type Side = ParsedDiff | null;

async function parsedOf(asked: Promise<{ readonly diff?: string | undefined }>): Promise<Side> {
  // One Git could not give has no lines to look in.
  const answer = await asked.catch(() => ({ diff: undefined }));
  return answer.diff === undefined ? null : parseUnifiedDiff(answer.diff);
}

/** The files of the repository with a change, as it is now. */
async function changesOf(link: Link, { id, repo }: ReadAt): Promise<readonly FileChange[]> {
  const info = await link.request('get-project-git-info', id);
  return info.repositories?.find((one) => one.path === repo)?.changes ?? [];
}

async function ownSide(link: Link, { id, repo }: ReadAt, changes: readonly FileChange[], { path, side }: { path: string; side: 'staged' | 'unstaged' }): Promise<Side> {
  const section = stagingSections(changes).find((one) => one.side === side);
  if (isFolderEntry(path) || !section?.changes.some((change) => change.path === path)) return null;
  return parsedOf(link.request('get-project-git-diff', id, repo, path, side));
}

interface Listing {
  readonly base: string;
  readonly changes: readonly Change[];
}

/** The files of the branch; null where it cannot be told. */
async function branchOf(link: Link, { id, repo }: ReadAt): Promise<Listing | null> {
  const answer = await link.computer('get-branch-changes', id, repo).catch(() => null);
  if (!answer || 'error' in answer) return null;
  return { base: answer.base.commit, changes: answer.changes };
}

async function branchSide(link: Link, { id, repo }: ReadAt, listing: Listing | null, path: string): Promise<Side> {
  const change = listing?.changes.find((one) => one.path === path);
  if (!listing || !change) return null;
  const from = change.oldPath;
  return parsedOf(link.computer('get-branch-diff', id, repo, { base: listing.base, path, ...(from ? { from } : {}) }));
}

const UNASKED: SideDiffs = { unstaged: undefined, staged: undefined, branch: undefined };

/** Reads the diffs that tell where the comments of these files are. */
export async function readSides(link: Link, at: ReadAt, files: readonly CommentedFile[]): Promise<FileSides> {
  const onBranch = files.filter((file) => file.where === 'branch');
  const uncommitted = files.filter((file) => file.where !== 'branch');
  const [changes, listing] = await Promise.all([uncommitted.length ? changesOf(link, at) : [], onBranch.length ? branchOf(link, at) : null]);
  const listed = listing?.changes ?? [];
  const namesNow = (some: readonly CommentedFile[], now: readonly Change[]): string[] => [...new Set(some.map((file) => renamed(file, now).path))];
  const branch = namesNow(onBranch, listed);
  const own = namesNow(uncommitted, changes);
  const sides = new Map<string, SideDiffs>();
  const put = (path: string, read: Partial<SideDiffs>): void => {
    sides.set(path, { ...(sides.get(path) ?? UNASKED), ...read });
  };
  await Promise.all([
    ...own.map(async (path) => {
      const [unstaged, staged] = await Promise.all([ownSide(link, at, changes, { path, side: 'unstaged' }), ownSide(link, at, changes, { path, side: 'staged' })]);
      put(path, { unstaged, staged });
    }),
    ...branch.map(async (path) => put(path, { branch: await branchSide(link, at, listing, path) })),
  ]);
  // In one order, whatever came first: a slow look takes another order for another answer.
  return { files: Object.fromEntries([...sides].toSorted(([a], [b]) => a.localeCompare(b))), own: changes, branch: listed };
}

/** The diffs of a file by side, unread ones while they are on their way. */
export const sidesOf = (read: FileSides | undefined, path: string): SideDiffs => read?.files[path] ?? UNASKED;

/** Reads them, and again when the repository changes; nothing is read with no file. */
export function useSides(at: ReadAt, files: readonly CommentedFile[]): Loaded<FileSides> {
  const asked = files.map((file) => `${file.where === 'branch' ? 'b' : 'u'}:${file.path}`);
  const read = (link: Link): Promise<FileSides> => readSides(link, at, files);
  const key = [...new Set(asked)].toSorted((a, b) => a.localeCompare(b)).join('\n');
  const loaded = useLoaded(`comment-sides:${at.id}\n${at.repo}\n${key}`, read);
  useFolderChanges([at.repo], loaded.reload);
  useSlowLook(loaded, read);
  return loaded;
}
