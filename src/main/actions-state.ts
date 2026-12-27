// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Actions view remembers between two reads, all in one place: the answers with their ETag, the logs of the
// finished steps, the workflow files of a commit and what is left of the REST budget.

import type { Cached, ParsedWorkflow, Rate } from './actions-types';
import { present as must } from '../common/unknown-values';

export const cache = new Map<string, Cached>(); // `${host} ${accept} ${path}` → { etag, body }
export const logs = new Map<string, { text: string; truncated: boolean }>(); // a finished step's log → { text, truncated }
export const files = new Map<string, { text: string; parsed: ParsedWorkflow }>(); // a workflow file at a commit → { text, parsed }
let rate: Rate | null = null; // the REST budget as GitHub last gave it

/** @public Reached by name through the module that re-exports it: knip does not follow it. */
export function resetCaches() {
  for (const map of [cache, logs, files]) map.clear();
  rate = null;
}

export function remember<V>(map: Map<string, V>, key: string, value: V, max: number) {
  map.delete(key);
  map.set(key, value);
  while (map.size > max) map.delete(must(map.keys().next().value, 'oldest entry'));
}

export function keepRate(given: Rate): void {
  rate = given;
}

export function rateNow() {
  return rate ? { ...rate } : null;
}
