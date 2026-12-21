// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The long work on the database, done in the indexing worker
// (workers/index-sessions.ts) between its other jobs: it never runs while
// sessions are indexed, and the windows go on meanwhile.
import type Database from 'better-sqlite3';
import { setTimeout as pause } from 'node:timers/promises';
import type { CompactResult } from '../../../shared/src/maintenance-types';
import { messageOf } from '../../common/unknown-values';
import { compact, mergeSearch } from './compact';

/** What the worker is asked for. */
export type MaintenanceJob = { kind: 'compact' } | { kind: 'merge-search' };

/** What came of it: `error` says why it was not done, in words for the user. */
export type MaintenanceResult = { error: string } | { compacted: CompactResult & { ms: number } } | { done: true };

/** The pause between two steps of a merge. */
const REST_MS = 20;

async function run(db: Database.Database, job: MaintenanceJob): Promise<MaintenanceResult> {
  if (job.kind === 'merge-search') {
    await mergeSearch(db, () => pause(REST_MS));
    return { done: true };
  }
  const started = Date.now();
  const sizes = compact(db);
  return { compacted: { ...sizes, ms: Date.now() - started } };
}

/** Does a job. A failure is an answer: the indexing did not fail. */
export async function maintain(db: Database.Database, job: MaintenanceJob): Promise<MaintenanceResult> {
  try {
    return await run(db, job);
  } catch (err) {
    return { error: messageOf(err) };
  }
}
