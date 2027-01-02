// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which diffs of the Changes are to be read, and what of a read is kept. Each comment asks for the diff of its file, and
// git reads it once for all of them; a file that may have changed since then is read again, whatever is on its way.
import type { DiffEntry, GitTabState } from './changes-model';

/** The reads of one diff, by the order they were asked in. */
interface Reads {
  asked: number;
  /** The last one that was kept: those before it are dropped when they land. */
  kept: number;
  /** Whether the last one was asked for since the repository was last read. */
  isCurrent: boolean;
}

const reads = new WeakMap<GitTabState, Map<string, Reads>>();

function readsIn(state: GitTabState): Map<string, Reads> {
  const all = reads.get(state) ?? new Map<string, Reads>();
  reads.set(state, all);
  return all;
}

function readsOf(state: GitTabState, key: string): Reads {
  const all = readsIn(state);
  const one = all.get(key) ?? { asked: 0, kept: 0, isCurrent: false };
  all.set(key, one);
  return one;
}

/** The repository was read again: every diff, on its way too, may be of before. What is held stays on screen until it is read again. */
export function outdateDiffs(state: GitTabState): void {
  for (const entry of state.diffs.values()) entry.stale = true;
  for (const one of readsIn(state).values()) one.isCurrent = false;
}

/** Nothing is held of it any more, and what is on its way is dropped. */
export function forgetDiff(state: GitTabState, key: string): void {
  state.diffs.delete(key);
  const one = readsOf(state, key);
  one.kept = one.asked;
}

/** Counts a read of a diff that is to be made; null when it is held or on its way. It gives what keeps the answer, and says whether it is to be drawn. */
export function startRead(state: GitTabState, key: string): ((next: DiffEntry) => boolean) | null {
  const one = readsOf(state, key);
  const held = state.diffs.get(key);
  const isOnItsWay = one.isCurrent && one.asked > one.kept;
  if (isOnItsWay || (held && !held.stale)) return null;
  one.asked += 1;
  one.isCurrent = true;
  const mine = one.asked;
  return (next) => {
    if (mine <= one.kept) return false;
    one.kept = mine;
    const prev = state.diffs.get(key);
    const isLast = mine === one.asked && one.isCurrent;
    state.diffs.set(key, isLast ? next : { ...next, stale: true });
    return !prev || !!prev.error || !!next.error || prev.diff !== next.diff;
  };
}
