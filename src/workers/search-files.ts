// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs one search or one replace of project-search.js off the main thread and
// posts its result back.
import * as threads from 'worker_threads';
import { narrowed } from '../common/narrow';
import { isRecord, messageOf } from '../common/unknown-values';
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

const isAbsentOr = (value: unknown, is: (given: unknown) => boolean): boolean => value === undefined || is(value);

function isSearchJob(value: unknown): value is SearchJob {
  return isRecord(value) && typeof value.root === 'string'
    && isAbsentOr(value.type, (type) => typeof type === 'string') && isAbsentOr(value.options, isRecord)
    && isAbsentOr(value.deadline, (deadline) => typeof deadline === 'number') && isAbsentOr(value.gate, (gate) => gate instanceof Int32Array);
}

if (!threads.parentPort) throw new Error('search-files must run in a worker thread');
const port = threads.parentPort;

let result: SearchResult | ReplaceResult;
try {
  // What project-search.ts started the thread with. Node declares it as anything.
  const given: unknown = Reflect.get(threads, 'workerData');
  const { type, root, options, deadline, gate } = narrowed(given, isSearchJob, 'a search job');
  result = type === 'replace'
    ? replaceInRoot(root, options, { deadline: deadline || Infinity, gate: gate ?? createGate() })
    : searchRoot(root, options, { deadline: deadline || Infinity });
} catch (err) {
  result = { ok: false, error: messageOf(err) };
}
port.postMessage(result);
