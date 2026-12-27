// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions-pending.ts — the Actions view's Pending jobs page: every job of the
// repository that has not started, and why it waits, read through the GitHub
// CLI with the account's own login (no GitHub App, no exporter).
//
// The reasons are the ones of Axirunners (github.com/Axiumine/axirunners):
// a job waits for approval, for a concurrency group, for GitHub's own machines,
// for a runner (all busy, all offline, or none with its labels), or a runner is
// idle and GitHub has not handed it the job yet. What is read:
//
//   - the unfinished runs (queued, waiting, pending, requested, in progress, and
//     the forks' runs that need approval), newest first, up to MAX_RUNS;
//   - the jobs of each of them, a few at a time;
//   - the runners the repository may use: its own (admins only) and, for an
//     organization, those of the runner groups open to it (organization admins
//     only). When some cannot be read, a job no known runner takes is "unknown",
//     never "no runner matches": the missing runner might be the one.

import * as pr from './pull-requests';
import { rateNow, repoPath, restJson, restPages, reword, withTarget } from './actions';
import { isList } from '../common/unknown-values';

type Target = pr.RepoTarget;
type Failure = { ok?: false; error: string; code?: string };

interface GhUser {
  login?: string;
}
interface GhRun {
  id: number;
  created_at: string;
  html_url: string;
  run_attempt?: number;
  name?: string;
  display_title?: string;
  path?: string;
  event?: string;
  status?: string | null;
  conclusion?: string | null;
  head_branch?: string;
  actor?: GhUser | null;
  triggering_actor?: GhUser | null;
}
interface GhJob {
  id: number;
  status: string;
  name?: string;
  created_at?: string;
  labels?: unknown;
  html_url?: string;
}
interface GhRunner {
  name?: string;
  status?: string;
  busy?: boolean;
  labels?: ({ name?: string } | null)[];
}
interface GhGroup {
  id: number;
  allows_public_repositories?: boolean;
}
interface GhRepo {
  private?: boolean;
  owner?: { type?: string } | null;
}

/** The job and run states that have not started yet. */
const WAITING_STATUSES = ['queued', 'waiting', 'pending', 'requested'];
/** What `status=` of the runs list asks for: everything unfinished, and the runs a fork needs approved. */
const RUN_STATUSES = [...WAITING_STATUSES, 'in_progress', 'action_required'];
/** Labels of GitHub's own machines. */
const HOSTED_PREFIXES = ['ubuntu-', 'windows-', 'macos-'];
const RUNS_PER_STATUS = 50;
const MAX_RUNS = 40;
const JOB_READERS = 6;

export type PendingReason = 'waiting_approval' | 'concurrency' | 'github_hosted' | 'no_runner' | 'runners_offline' | 'runners_busy' | 'idle_runner_available' | 'no_jobs' | 'unknown';

export interface RunnerInfo {
  name: string;
  online: boolean;
  busy: boolean;
  labels: string[];
}

export interface PendingJob {
  /** Unique in the list: the run and the job (or the run alone). */
  key: string;
  runId: number;
  attempt: number;
  /** Null for a run that has no job yet. */
  jobId: number | null;
  workflow: string;
  title: string;
  job: string;
  branch: string;
  event: string;
  actor: string;
  labels: string[];
  state: string;
  reason: PendingReason;
  url: string;
  /** When it was created, as GitHub gives it: the wait counts from then. */
  since: string;
}

export function toRunner(r: GhRunner): RunnerInfo {
  return {
    name: r.name || '',
    online: r.status === 'online',
    busy: !!r.busy,
    labels: (r.labels || []).flatMap((l) => (l && l.name ? [l.name.toLowerCase()] : [])),
  };
}

/**
 * Why a job waits. `complete` says every runner the repository may use was
 * read: without that, "no runner has these labels" cannot be told.
 */
export function pendingReason(status: string, labels: string[], runners: RunnerInfo[], complete: boolean): PendingReason {
  if (status === 'waiting' || status === 'action_required') return 'waiting_approval';
  if (status === 'pending') return 'concurrency';
  const wanted = labels.map((l) => l.toLowerCase());
  const matching = runners.filter((r) => wanted.every((l) => r.labels.includes(l)));
  if (!matching.length) {
    if (wanted.length && wanted.every((l) => HOSTED_PREFIXES.some((p) => l.startsWith(p)))) return 'github_hosted';
    return complete ? 'no_runner' : 'unknown';
  }
  const online = matching.filter((r) => r.online);
  if (!online.length) return 'runners_offline';
  return online.every((r) => r.busy) ? 'runners_busy' : 'idle_runner_available';
}

const stringList = (value: unknown): string[] => (isList(value) ? value.filter((v): v is string => typeof v === 'string') : []);

interface RunContext {
  runners: RunnerInfo[];
  complete: boolean;
}

function runFields(run: GhRun) {
  const who = run.triggering_actor || run.actor;
  return {
    runId: run.id,
    attempt: run.run_attempt || 1,
    workflow: run.name || (run.path || '').replace(/^.*\//, '').replace(/\.ya?ml$/, ''),
    title: run.display_title || '',
    branch: run.head_branch || '',
    event: run.event || '',
    actor: (who && who.login) || '',
  };
}

/** A run that has no job to show: it waits as a whole (an approval, a concurrency group, GitHub not having made its jobs yet). */
function wholeRun(run: GhRun): PendingJob {
  const status = run.conclusion === 'action_required' ? 'action_required' : run.status || '';
  const reasons: Record<string, PendingReason | undefined> = { waiting: 'waiting_approval', action_required: 'waiting_approval', pending: 'concurrency' };
  const states: Record<string, string | undefined> = { action_required: 'approval', requested: 'queued' };
  return {
    ...runFields(run),
    key: `${run.id}`,
    jobId: null,
    job: '',
    labels: [],
    state: states[status] || status,
    reason: reasons[status] || 'no_jobs',
    url: run.html_url,
    since: run.created_at,
  };
}

/** The waiting jobs of one unfinished run; the run itself when it waits and has no job running or waiting. */
export function runEntries(run: GhRun, jobs: GhJob[], context: RunContext): PendingJob[] {
  const waiting = jobs.filter((j) => WAITING_STATUSES.includes(j.status));
  const entries = waiting.map((j): PendingJob => {
    const labels = stringList(j.labels);
    const { status } = j;
    return {
      ...runFields(run),
      key: `${run.id}:${j.id}`,
      jobId: j.id,
      job: j.name || '',
      labels,
      state: status === 'requested' ? 'queued' : status,
      reason: pendingReason(status, labels, context.runners, context.complete),
      url: j.html_url || run.html_url,
      since: j.created_at || run.created_at,
    };
  });
  const running = jobs.some((j) => j.status === 'in_progress');
  if (!entries.length && !running && run.status !== 'in_progress') entries.push(wholeRun(run));
  return entries;
}

/** The unfinished runs, newest first. */
async function unfinishedRuns(target: Target): Promise<{ ok: true; runs: GhRun[]; truncated: boolean } | Failure> {
  const answers = await Promise.all(RUN_STATUSES.map((status) => restJson<{ workflow_runs?: GhRun[] }>(target, `${repoPath(target)}/actions/runs?status=${status}&per_page=${RUNS_PER_STATUS}`)));
  const byId = new Map<number, GhRun>();
  for (const answer of answers) {
    if (!answer.ok) return answer;
    for (const run of answer.json.workflow_runs || []) byId.set(run.id, run);
  }
  const runs = [...byId.values()].sort((a, b) => b.created_at.localeCompare(a.created_at));
  return { ok: true, runs: runs.slice(0, MAX_RUNS), truncated: runs.length > MAX_RUNS };
}

/** `fn` over `items`, at most `size` at a time, in order. */
export async function mapPool<T, R>(items: T[], size: number, fn: (item: T) => Promise<R>): Promise<R[]> {
  const out: R[] = [];
  const queue = items.entries();
  const worker = async (): Promise<void> => {
    for (const [index, item] of queue) out[index] = await fn(item);
  };
  await Promise.all(Array.from({ length: Math.min(size, items.length) }, worker));
  return out;
}

async function jobsOf(target: Target, run: GhRun): Promise<GhJob[]> {
  const answer = await restPages<GhJob>(target, `${repoPath(target)}/actions/runs/${run.id}/jobs?filter=latest`, 'jobs', { max: 1 });
  return answer.ok ? answer.items : [];
}

/** The runners of the groups of the organization that are open to the repository; `complete` false when one list could not be read. */
async function organizationRunners(target: Target, isPrivate: boolean): Promise<{ runners: RunnerInfo[]; complete: boolean }> {
  const base = `orgs/${target.owner}/actions/runner-groups`;
  const groups = await restPages<GhGroup>(target, `${base}?visible_to_repository=${encodeURIComponent(target.repo)}`, 'runner_groups', { max: 1 });
  if (!groups.ok) return { runners: [], complete: false };
  // A group that does not serve public repositories is closed to a public one.
  const open = groups.items.filter((g) => isPrivate || g.allows_public_repositories !== false);
  const lists = await Promise.all(open.map((g) => restPages<GhRunner>(target, `${base}/${g.id}/runners`, 'runners', { max: 3 })));
  const runners = lists.flatMap((l) => (l.ok ? l.items.map(toRunner) : []));
  return { runners, complete: lists.every((l) => l.ok) };
}

async function readRunners(target: Target, repo: GhRepo): Promise<RunContext> {
  const own = await restPages<GhRunner>(target, `${repoPath(target)}/actions/runners`, 'runners', { max: 3 });
  const runners = own.ok ? own.items.map(toRunner) : [];
  const read = !!own.ok;
  if (!repo.owner || repo.owner.type !== 'Organization') return { runners, complete: read };
  const org = await organizationRunners(target, !!repo.private);
  return { runners: [...runners, ...org.runners], complete: read && org.complete };
}

/**
 * The jobs of the repository that wait, longest waiting first, each with its
 * reason; `runs` and `truncated` say how many unfinished runs were looked at.
 */
export async function pendingJobs(dir: string, { remote = null }: { remote?: string | null } = {}) {
  const { target, failure } = await withTarget(dir, remote);
  if (failure) return failure;
  const repo = await restJson<GhRepo>(target, repoPath(target));
  if (!repo.ok) return { ...reword(repo), ...pr.targetSummary(target) };
  const open = await unfinishedRuns(target);
  if (!open.ok) return { ...reword(open), ...pr.targetSummary(target) };
  const [context, read] = await Promise.all([readRunners(target, repo.json), mapPool(open.runs, JOB_READERS, async (run) => ({ run, jobs: await jobsOf(target, run) }))]);
  const jobs = read.flatMap(({ run, jobs: list }) => runEntries(run, list, context));
  jobs.sort((a, b) => a.since.localeCompare(b.since));
  return {
    ok: true as const,
    ...pr.targetSummary(target),
    owner: target.owner,
    repo: target.repo,
    jobs,
    runs: open.runs.length,
    truncated: open.truncated,
    runnersComplete: context.complete,
    rate: rateNow(),
  };
}
