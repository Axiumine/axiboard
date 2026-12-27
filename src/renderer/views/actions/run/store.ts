// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the run and job pages keep between paints and visits (RunView.tsx): what they read, which steps are open, the logs,
// the folded groups, the log search and the graph's zoom, and the calls that look after it.
import type { Entry, JobAnswer, RunAnswer, StepLog } from './types';

export interface Store {
  runs: Map<string, Entry<RunAnswer>>;
  jobs: Map<string, Entry<JobAnswer>>;
  stepLogs: Map<string, StepLog>;
  openSteps: Map<string, Set<number>>;
  folded: Map<string, Set<number>>;
  timestamps: boolean;
  logSearch: string;
  logHit: number;
  current: number | null;
  graphOpen: Set<string>;
  zoom: number;
  seq: number;
  /** The time of the last paint: what the page's relative times and running durations are computed against. */
  now: Date;
}

export const newStore = (): Store => ({
  runs: new Map(),
  jobs: new Map(),
  stepLogs: new Map(),
  openSteps: new Map(),
  folded: new Map(),
  timestamps: false,
  logSearch: '',
  logHit: 0,
  current: null,
  graphOpen: new Set(),
  zoom: 1,
  seq: 0,
  now: new Date(),
});

export const entry = <T>(): Entry<T> => ({ data: null, error: null, errorCode: null, loading: false, request: 0 });

/**
 * The entry of `map` under `key`, made when there is none; the tab's repository data (`keep`) gets it too, as
 * `<prefix>:<key>`, which its sidebar and polling read.
 */
export function entryFor<T>(map: Map<string, Entry<T>>, key: string, keep: Map<string, unknown> | undefined, prefix: 'run' | 'job'): Entry<T> {
  const known = map.get(key);
  if (known) return known;
  const made = entry<T>();
  map.set(key, made);
  keep?.set(`${prefix}:${key}`, made);
  return made;
}

/** The oldest entries of `map` go while it holds more than `limit`; `keep` hears of each. */
export function dropOldest(map: Map<string, unknown>, limit: number, keep?: Map<string, unknown>, prefix?: 'run' | 'job'): void {
  for (const oldest of [...map.keys()]) {
    if (map.size <= limit) break;
    map.delete(oldest);
    keep?.delete(`${prefix}:${oldest}`);
  }
}

/** The answer a run page keeps its store under: the scope it was made for, and the store. */
export interface KeptStore {
  id: string;
  store: Store;
}
