// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs one search or one replace of project-search.js off the main thread and
// posts its result back.
import { parentPort, workerData } from 'worker_threads';
import { replaceInRoot, searchRoot } from '../main/project-search';
import type { ReplaceResult, SearchResult, RawSearchOptions } from '../main/project-search';
import { createGate } from '../main/replace-gate';
import type { ReplaceGate } from '../main/replace-gate';

interface SearchJob {
  type?: string;
  root: string;
  options?: RawSearchOptions;
  deadline?: number;
  gate?: ReplaceGate;
}

let result: SearchResult | ReplaceResult;
try {
  const { type, root, options, deadline, gate } = (workerData || {}) as SearchJob;
  result = type === 'replace'
    ? replaceInRoot(root, options, { deadline: deadline || Infinity, gate: gate ?? createGate() })
    : searchRoot(root, options, { deadline: deadline || Infinity });
} catch (err) {
  result = { ok: false, error: (err as Error).message };
}
parentPort!.postMessage(result);
