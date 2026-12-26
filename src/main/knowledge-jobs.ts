// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// CBM's index jobs, as the Node Knowledge tab follows them (knowledge.ts): asked after until they end, and said
// with 'knowledge-changed' as they move.

import { messageIn } from '../common/unknown-values';
import { deps, memory } from './knowledge-state';
import { changed, projectsWithFolder } from './knowledge-folders';
import { textOf } from './knowledge-text';
import type { Dict, Job, JobAnswer, JobView } from './knowledge-types';

export const JOB_DONE = new Set<string>(['succeeded', 'failed', 'cancelled']);
const JOB_STATES = new Set<string>(['queued', 'running', 'cancelling', 'succeeded', 'failed', 'cancelled']);
// A job longer than this, or this many answers without a state CBM knows, is given up.
const JOB_MAX_MS = 2 * 60 * 60 * 1000;
const POLL_UNKNOWN_MAX = 10;
const POLL_MS = 1000;
const POLL_ERRORS_MAX = 10;

export function jobFor(folderPath: string): JobView | null {
  const job = memory.jobs.get(folderPath);
  return job ? { state: job.state, mode: job.mode, kind: job.kind, startedAt: job.startedAt, finishedAt: job.finishedAt || null, error: job.error || null } : null;
}

export function announceJob(folderPath: string): void {
  for (const id of projectsWithFolder(folderPath)) changed(id, folderPath, 'job');
}

export function failJob(job: Job, error: Job['error']): void {
  job.state = 'failed';
  job.error = error;
}

/** What the polls of one job have counted: errors in a row, and answers without a state in a row. */
interface Tally {
  errors: number;
  unknown: number;
}

/** Counts an answer without a state CBM uses (a job the daemon lost on a restart is not progress), and gives the job up after too many. */
function noteLost(job: Job, state: unknown, tally: Tally): void {
  tally.unknown += 1;
  if (tally.unknown < POLL_UNKNOWN_MAX) return;
  const named = typeof state === 'string' ? ` (${state})` : '';
  failJob(job, `codebase-memory-mcp lost track of the job${named}`);
}

/** What the answer says went wrong is the job's error, when it says anything: none unless the job ended badly. */
function noteError(job: Job, state: string, answer: JobAnswer): void {
  const said = answer.error || answer.message;
  if (said) job.error = JOB_DONE.has(state) && state !== 'succeeded' ? textOf(said) : null;
}

function noteAnswer(folderPath: string, job: Job, answer: JobAnswer | null | undefined, tally: Tally): void {
  const state = answer?.state || answer?.status;
  if (typeof state !== 'string' || !JOB_STATES.has(state)) {
    noteLost(job, state, tally);
    return;
  }
  tally.unknown = 0;
  if (state === job.state) return;
  job.state = state;
  noteError(job, state, answer as JobAnswer);
  announceJob(folderPath);
}

async function askJob(folderPath: string, job: Job, repoArgs: Dict, tally: Tally): Promise<void> {
  try {
    const answer = await deps.client.call('index_repository', { ...repoArgs, status: true }, { job: true });
    tally.errors = 0;
    noteAnswer(folderPath, job, answer, tally);
  } catch (err) {
    tally.errors += 1;
    if (tally.errors >= POLL_ERRORS_MAX) failJob(job, messageIn(err));
  }
}

export async function pollJob(folderPath: string, job: Job, repoArgs: Dict): Promise<Job> {
  const tally: Tally = { errors: 0, unknown: 0 };
  while (!JOB_DONE.has(job.state)) {
    await new Promise<void>(r => deps.timers.setTimeout(r, POLL_MS));
    if (memory.jobs.get(folderPath) !== job) return job;
    if (deps.now() - job.startedAt > JOB_MAX_MS) {
      failJob(job, 'codebase-memory-mcp did not finish within two hours');
      break;
    }
    await askJob(folderPath, job, repoArgs, tally);
  }
  job.finishedAt = deps.now();
  announceJob(folderPath);
  return job;
}
