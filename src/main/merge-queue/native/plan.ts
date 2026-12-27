// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which entries come next: by priority, then by age, an entry never before the ones it waits for (`after`). Also what
// a rejected or cancelled entry does to the ones that wait for it. Nothing here touches git or the disk.

import type { RejectReason } from '../engine';
import { entryRef } from './repo';
import type { Emit, State, StoredEntry } from './store';

const WEIGHTS = { low: 0, normal: 1, high: 2, urgent: 3 };

type ById = ReadonlyMap<string, StoredEntry>;

export const byId = (entries: StoredEntry[]): ById => new Map(entries.map((entry) => [entry.id, entry]));

/** Cancelled or abandoned: nothing brings it back. */
export const isGone = ({ state, reason }: StoredEntry): boolean => state === 'rejected' && (reason === 'cancelled' || reason === 'abandoned');

/** Rejected, and someone still has to deal with it. */
export const isFailure = (entry: StoredEntry): boolean => entry.state === 'rejected' && !isGone(entry);

/** Every entry this one waits for, through the ones those wait for. */
function ancestors(entry: StoredEntry, all: ById): StoredEntry[] {
  const found = new Set<StoredEntry>();
  const next = [entry];
  for (const one of next) {
    for (const id of one.after) {
      const parent = all.get(id);
      if (!parent || parent.state === 'landed' || found.has(parent)) continue;
      found.add(parent);
      next.push(parent);
    }
  }
  return [...found];
}

/** The rejected entry that holds this one back, a cancelled one before a failed one. */
export function heldBy(entry: StoredEntry, all: ById): StoredEntry | null {
  const rejected = ancestors(entry, all).filter((parent) => parent.state === 'rejected');
  return rejected.find(isGone) ?? rejected.at(0) ?? null;
}

/** The entries not landed that wait for `id`, through one another. */
export function descendants(entries: StoredEntry[], id: string): StoredEntry[] {
  const found: StoredEntry[] = [];
  const next = [id];
  for (const parent of next) {
    for (const entry of entries) {
      if (entry.state === 'landed' || next.includes(entry.id) || !entry.after.includes(parent)) continue;
      next.push(entry.id);
      found.push(entry);
    }
  }
  return found;
}

/** An entry that waits for itself, through others. */
const inCycle = (entry: StoredEntry, all: ById): boolean => ancestors(entry, all).includes(entry);

/** Every entry this one waits for is landed, unknown, or in `ready`. */
export function depsReady(entry: StoredEntry, all: ById, ready: ReadonlySet<string>): boolean {
  return entry.after.every((id) => {
    const parent = all.get(id);
    return !parent || parent.state === 'landed' || ready.has(id);
  });
}

const order = (a: StoredEntry, b: StoredEntry): number => WEIGHTS[b.priority] - WEIGHTS[a.priority] || Number(a.submittedAt) - Number(b.submittedAt) || a.id.localeCompare(b.id);

/** The next batch, `limit` entries at most, each after the ones it waits for. */
export function selectBatch(entries: StoredEntry[], limit: number): string[] {
  const all = byId(entries);
  const queued = entries.filter((entry) => entry.state === 'queued' && !heldBy(entry, all)).sort(order);
  const taken = new Set<string>();
  while (taken.size < limit) {
    const next = queued.find((entry) => !taken.has(entry.id) && depsReady(entry, all, taken));
    if (!next) break;
    taken.add(next.id);
  }
  return [...taken];
}

/** Over, with no way back: a cancelled, replaced or abandoned entry. Its ref is for the caller to drop. */
export function close(entry: StoredEntry, reason: RejectReason, summary: string): string {
  Object.assign(entry, { state: 'rejected', reason, summary, finishedAt: Date.now(), ownerExpiresAt: null, claim: null, card: null });
  return entryRef(entry.id);
}

export interface Closing {
  reason: 'cancelled' | 'abandoned';
  summary: string;
}

/** Closes an entry and says so. */
export function closeAndTell(entry: StoredEntry, { reason, summary }: Closing, emit: Emit): string {
  const ref = close(entry, reason, summary);
  emit({ kind: reason === 'cancelled' ? 'cancelled' : 'other', entryId: entry.id, commit: entry.commit, detail: summary });
  return ref;
}

const expired = (entry: StoredEntry, now: number): boolean => entry.ownerExpiresAt !== null && entry.ownerExpiresAt <= now;

/** A failure nobody dealt with in time goes, with what waits for it, when something does wait. */
function reap(state: State, emit: Emit): string[] {
  const now = Date.now();
  const refs: string[] = [];
  for (const entry of state.entries.filter((one) => isFailure(one) && expired(one, now))) {
    const waiting = descendants(state.entries, entry.id);
    if (!waiting.some((one) => one.state === 'queued')) continue;
    const summary = `owner window expired (owner ${entry.owner ?? 'unknown'})`;
    refs.push(closeAndTell(entry, { reason: 'abandoned', summary }, emit));
    for (const one of waiting.filter((each) => !isGone(each))) {
      refs.push(closeAndTell(one, { reason: 'cancelled', summary: `parent ${entry.id} abandoned: owner window expired` }, emit));
    }
  }
  return refs;
}

export interface Tidied {
  /** The refs that keep nothing any more. */
  refs: string[];
  /** What was cancelled because it waited for a cancelled entry, and what waited for itself. */
  rejected: string[];
}

/** Before a batch is chosen: abandoned failures go, then what can never land. */
export function tidy(state: State, emit: Emit): Tidied {
  const refs = reap(state, emit);
  const rejected: string[] = [];
  const all = byId(state.entries);
  for (const entry of state.entries.filter((one) => one.state === 'queued')) {
    const parent = heldBy(entry, all);
    if (parent && isGone(parent)) {
      refs.push(closeAndTell(entry, { reason: 'cancelled', summary: `parent ${parent.id} cancelled` }, emit));
      rejected.push(entry.id);
    } else if (inCycle(entry, all)) {
      const summary = 'dependency cycle detected in the entries it waits for';
      Object.assign(entry, { state: 'rejected', reason: 'dependency', summary, finishedAt: Date.now() });
      emit({ kind: 'rejected', entryId: entry.id, commit: entry.commit, detail: summary });
      rejected.push(entry.id);
    }
  }
  return { refs, rejected };
}
