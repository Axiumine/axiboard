// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The long work on the database, done in the indexing worker
// (workers/index-sessions.ts) between its other jobs: it never runs while
// sessions are indexed, and the windows go on meanwhile.
import type Database from 'better-sqlite3';
import { setTimeout as pause } from 'node:timers/promises';
import { countActivity, type ActivityCounts, type CountAsk } from '../activity/counts';
import { forgetBefore, forgetGone } from '../activity/forget';
import type { CompactResult } from '../../../shared/src/maintenance-types';
import { messageOf } from '../../common/unknown-values';
import { compact, mergeSearch } from './compact';
import { findPullRequests } from './find-pull-requests';
import { measureProject, type MeasuredProject } from './project-bytes';

/** What the worker is asked for. */
export type MaintenanceJob =
  | { kind: 'compact' }
  | { kind: 'merge-search' }
  | { kind: 'forget-gone' }
  | { kind: 'forget-before'; sessionIds: string[]; before: string }
  | { kind: 'find-pull-requests' }
  | { kind: 'measure-project'; projectId: string; sessionIds: string[]; before: string }
  | ({ kind: 'count-activity' } & CountAsk);

/** What came of it: `error` says why it was not done, in words for the user. */
export type MaintenanceResult = { error: string } | { compacted: CompactResult & { ms: number } } | { measured: MeasuredProject } | { counted: ActivityCounts } | { done: true };

/** The pause between two steps of a long job, for the other writes. */
const REST_MS = 20;
const rest = (): Promise<unknown> => pause(REST_MS);

async function run(db: Database.Database, job: MaintenanceJob): Promise<MaintenanceResult> {
  if (job.kind === 'compact') {
    const started = Date.now();
    const sizes = compact(db);
    return { compacted: { ...sizes, ms: Date.now() - started } };
  }
  if (job.kind === 'measure-project') return { measured: measureProject(db, job) };
  if (job.kind === 'count-activity') return { counted: countActivity(db, job) };
  if (job.kind === 'merge-search') await mergeSearch(db, rest);
  else if (job.kind === 'forget-gone') await forgetGone(db, rest);
  else if (job.kind === 'find-pull-requests') await findPullRequests(db, rest);
  else await forgetBefore(db, job, rest);
  return { done: true };
}

/** Does a job. A failure is an answer: the indexing did not fail. */
export async function maintain(db: Database.Database, job: MaintenanceJob): Promise<MaintenanceResult> {
  try {
    return await run(db, job);
  } catch (err) {
    return { error: messageOf(err) };
  }
}
