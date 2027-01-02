// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which diffs of the Changes are to be read, and what of a read is kept: each comment asks for the diff of its file, and
// git reads it once for all of them.
import type { DiffEntry, GitRepo, GitTabState } from './changes-model';

/** The first reads of a diff that are still running, each with the reading of its repository it was asked with. */
const firstReads = new WeakMap<GitTabState, Map<string, GitRepo>>();

export function firstReadsOf(state: GitTabState): Map<string, GitRepo> {
  const first = firstReads.get(state) ?? new Map<string, GitRepo>();
  firstReads.set(state, first);
  return first;
}

/** One read of a diff: what was held of it then, if anything. */
export interface Reading {
  first: Map<string, GitRepo>;
  key: string;
  repo: GitRepo;
  cached: DiffEntry | undefined;
}

/** Whether a diff is to be read: not one that is held, unless it is of before the last refresh, nor one on its way. */
export function isToRead({ first, key, repo, cached }: Reading): boolean {
  return cached ? !!cached.stale && !cached.refreshing : first.get(key) !== repo;
}

/** Keeps what was read; whether it is to be drawn. */
export function keepDiff({ diffs }: GitTabState, { first, key, repo, cached }: Reading, next: DiffEntry): boolean {
  const prev = diffs.get(key);
  // Of two first reads, with the repository read again in between, the later one counts, whichever lands first.
  const isLast = first.get(key) === repo;
  if (isLast) first.delete(key);
  else if (prev && !cached) return false;
  diffs.set(key, next);
  if (!prev) return true;
  if (prev !== cached && !isLast) return false; // a newer read already landed
  return !!prev.error || !!next.error || prev.diff !== next.diff;
}
