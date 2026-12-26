// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One run of the Actions view as its summary page shows it.

import * as pr from './pull-requests';
import { runAnnotations, type JobAnnotations } from './actions-annotations';
import { bad, isSha, isWorkflowPath, validId, validInt } from './actions-checks';
import {
  normalizeApproval, normalizeArtifact, normalizeConcurrency, normalizeJob, normalizePending, normalizeRun, present,
} from './actions-normalize';
import { repoPath, restJson, restPages, reword } from './actions-rest';
import { rateNow } from './actions-state';
import { withTarget } from './actions-target';
import type { GhApproval, GhArtifact, GhConcurrency, GhJob, GhPending, GhRun, ParsedWorkflow, Rate, Target } from './actions-types';
import { workflowFileAt } from './actions-yaml';

// A run "Run workflow" has just started can be a 404 for a moment even after
// GitHub has answered 200 for it (its copies catch up): a 404 is tried again
// before the view says "Not found" (the tests shorten this).
export const RUN_RETRY = { tries: 3, delayMs: 1500 };

/** The attempt asked for: null for the latest one, undefined when it is not the number of an attempt. */
function attemptOf(attempt: unknown): number | null | undefined {
  if (attempt === null || attempt === undefined) return null;
  return validInt(attempt, 1, 100) ?? undefined;
}

/** The reads of a run's page. */
async function readRunOnce(target: Target, base: string, attemptNo: number | null) {
  const runPath = attemptNo ? `${base}/attempts/${attemptNo}` : base;
  const jobsPath = attemptNo ? `${base}/attempts/${attemptNo}/jobs` : `${base}/jobs?filter=latest`;
  const [runAnswer, latest, jobs, artifacts] = await Promise.all([
    restJson<GhRun>(target, runPath),
    attemptNo ? restJson<GhRun>(target, base) : null,
    restPages<GhJob>(target, jobsPath, 'jobs'),
    restPages<GhArtifact>(target, `${base}/artifacts`, 'artifacts', { max: 3 }),
  ]);
  return { runAnswer, latest, jobs, artifacts };
}

type Reads = Awaited<ReturnType<typeof readRunOnce>>;

/** The same, tried again while GitHub does not know the run yet. */
async function readRun(target: Target, base: string, attemptNo: number | null): Promise<Reads> {
  let reads = await readRunOnce(target, base, attemptNo);
  for (let i = 1; i < RUN_RETRY.tries && (reads.runAnswer.code === 'not-found' || reads.jobs.code === 'not-found'); i++) {
    await new Promise(resolve => setTimeout(resolve, RUN_RETRY.delayMs));
    reads = await readRunOnce(target, base, attemptNo);
  }
  return reads;
}

function attemptsOf(latest: Reads['latest'], theRun: ReturnType<typeof normalizeRun>): number {
  if (!latest?.ok) return theRun.attempt;
  return latest.json.run_attempt || theRun.attempt;
}

type Jobs = Extract<Reads['jobs'], { ok: true }>;

/** The page's answer before the reads that depend on the run's state. */
function resultOf(theRun: ReturnType<typeof normalizeRun>, attemptNo: number | null, reads: Reads, jobs: Jobs) {
  return {
    run: theRun,
    attempt: attemptNo || theRun.attempt,
    attempts: attemptsOf(reads.latest, theRun),
    jobs: jobs.items.map(normalizeJob),
    jobsTruncated: jobs.truncated,
    artifacts: reads.artifacts.ok ? reads.artifacts.items.map(normalizeArtifact).filter(a => !a.expired) : [],
    pendingDeployments: [] as ReturnType<typeof normalizePending>[],
    approvals: [] as ReturnType<typeof normalizeApproval>[],
    concurrency: [] as ReturnType<typeof normalizeConcurrency>,
    annotations: {} as JobAnnotations,
    workflow: { jobs: [] as ParsedWorkflow['jobs'], error: null as string | null, dynamic: !isWorkflowPath(theRun.path) },
    rate: null as Rate | null,
  };
}

type Result = ReturnType<typeof resultOf>;

async function addPending(target: Target, base: string, result: Result): Promise<void> {
  const answer = await restJson<GhPending[]>(target, `${base}/pending_deployments`);
  if (answer.ok && Array.isArray(answer.json)) result.pendingDeployments = answer.json.filter(present).map(normalizePending);
}

async function addApprovals(target: Target, base: string, result: Result): Promise<void> {
  const answer = await restJson<GhApproval[]>(target, `${base}/approvals`);
  if (answer.ok && Array.isArray(answer.json)) result.approvals = answer.json.filter(present).map(normalizeApproval);
}

async function addConcurrency(target: Target, base: string, result: Result): Promise<void> {
  const answer = await restJson<GhConcurrency>(target, `${base}/concurrency_groups`);
  if (answer.ok) result.concurrency = normalizeConcurrency(answer.json);
}

async function addAnnotations(target: Target, result: Result): Promise<void> {
  const byJob = await runAnnotations(target, result.run.checkSuiteNodeId);
  const ids = new Set(result.jobs.map(j => j.id));
  for (const [jobId, list] of Object.entries(byJob)) if (ids.has(Number(jobId))) result.annotations[jobId] = list;
}

async function addWorkflowJobs(target: Target, result: Result): Promise<void> {
  const file = await workflowFileAt(target, result.run.path, result.run.sha);
  if (file.ok) result.workflow.jobs = file.parsed.jobs;
  else result.workflow.error = file.error;
}

/** What a run's page reads besides, each only when the run's state calls for it, filling its part of `result`. */
function extraReads(target: Target, base: string, result: Result): Promise<void>[] {
  const { status, sha } = result.run;
  const extra: Promise<void>[] = [];
  if (status === 'waiting') extra.push(addPending(target, base, result), addApprovals(target, base, result));
  if (status === 'pending' || status === 'queued') extra.push(addConcurrency(target, base, result));
  if (result.jobs.some(j => j.status === 'completed')) extra.push(addAnnotations(target, result));
  if (!result.workflow.dynamic && isSha(sha)) extra.push(addWorkflowJobs(target, result));
  return extra;
}

/**
 * One run as its summary page shows it. With `attempt`, that attempt and its
 * jobs; `attempts` says how many there are.
 * @public Reached by name through the module that re-exports it: knip does not follow it.
 */
export async function run(dir: string, { remote = null, runId, attempt = null }: { remote?: string | null; runId?: unknown; attempt?: unknown } = {}) {
  const id = validId(runId);
  if (!id) return bad('Not a workflow run');
  const attemptNo = attemptOf(attempt);
  if (attemptNo === undefined) return bad('Not an attempt');
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const summary = pr.targetSummary(target);
  const base = `${repoPath(target)}/actions/runs/${id}`;
  const reads = await readRun(target, base, attemptNo);
  const { runAnswer, jobs } = reads;
  const notFound = 'GitHub does not know this workflow run, or your account cannot see it.';
  if (!runAnswer.ok) return { ...reword(runAnswer, notFound), ...summary };
  if (!jobs.ok) return { ...reword(jobs, notFound), ...summary };
  const result = resultOf(normalizeRun(runAnswer.json, target), attemptNo, reads, jobs);
  await Promise.all(extraReads(target, base, result));
  result.rate = rateNow();
  return { ok: true, ...summary, ...result };
}
