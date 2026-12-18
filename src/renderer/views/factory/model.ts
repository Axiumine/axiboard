// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab's pure helpers: which board column a job is in, who needs the
// user, and the short texts of a card.
import type { FactoryJobView, FactorySettings, FactoryStage, ReviewerRole, ReviewState, StageRunRecord } from '../../../common/factory/types';
import { STAGE_LABELS } from './labels';

export interface BoardColumn {
  key: string;
  label: string;
  stages: readonly FactoryStage[];
}

/** The board's columns, left to right. needs-info and needs-human are in the inbox, not here. */
export const BOARD_COLUMNS: readonly BoardColumn[] = [
  { key: 'queued', label: 'Queued', stages: ['queued'] },
  { key: 'intake', label: 'Intake', stages: ['intake'] },
  { key: 'spec', label: 'Spec', stages: ['spec'] },
  { key: 'build', label: 'Build', stages: ['build', 'gate'] },
  { key: 'review', label: 'Review', stages: ['review', 'approve'] },
  { key: 'pr', label: 'PR ready', stages: ['pr-ready', 'merging'] },
  { key: 'done', label: 'Done', stages: ['merged', 'rejected', 'stopped'] },
];

export interface ColumnJobs extends BoardColumn {
  jobs: FactoryJobView[];
}

const time = (iso: string): number => Date.parse(iso);

/** The jobs of each column, the last updated first. */
export function columnsOf(jobs: readonly FactoryJobView[]): ColumnJobs[] {
  return BOARD_COLUMNS.map((column) => {
    const inColumn = jobs.filter(job => column.stages.includes(job.stage)).sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
    // The column of the jobs that are ready is about branches when all of its jobs wait for a merge by hand.
    const local = inColumn.length > 0 && inColumn.every(isLocalReady);
    return { ...column, label: local ? LOCAL_READY_LABEL : column.label, jobs: inColumn };
  });
}

/** The jobs that wait for the user (a question or a decision), the oldest first. */
export function needsYou(jobs: readonly FactoryJobView[]): FactoryJobView[] {
  return jobs.filter(job => job.stage === 'needs-info' || job.stage === 'needs-human').sort((a, b) => time(a.updatedAt) - time(b.updatedAt));
}

/** The jobs whose pull request (or branch) waits for the user's review, the oldest first. */
export function prReady(jobs: readonly FactoryJobView[]): FactoryJobView[] {
  return jobs.filter(job => job.stage === 'pr-ready').sort((a, b) => time(a.updatedAt) - time(b.updatedAt));
}

/** A job in one of these stages is over: it blocks nothing and its work item may run again. */
export const FINAL_STAGES: readonly FactoryStage[] = ['merged', 'rejected', 'stopped'];

/** The stage of the job each work item key is in now, for the jobs that are not over (a finished job does not block a new run). */
export function busyKeys(jobs: readonly FactoryJobView[]): ReadonlyMap<string, FactoryStage> {
  const busy = new Map<string, FactoryStage>();
  for (const job of jobs) {
    if (!FINAL_STAGES.includes(job.stage) && !busy.has(job.item.key)) busy.set(job.item.key, job.stage);
  }
  return busy;
}

/** A job that waits for a merge by hand: ready, with no pull request (a folder without GitHub). */
export function isLocalReady(job: FactoryJobView): boolean {
  return job.stage === 'pr-ready' && job.pr === undefined;
}

/** What a job that waits for a merge by hand is called, where a pull request would be named. */
export const LOCAL_READY_LABEL = 'Branch ready';

/** The stage of a job as the user reads it: a job with no pull request is not "PR ready". */
export function stageLabelOf(job: FactoryJobView): string {
  return isLocalReady(job) ? LOCAL_READY_LABEL : STAGE_LABELS[job.stage];
}

/** The title of a group of jobs that wait for the user's review: pull requests, or "Ready for you" when one of them has none. */
export function readyGroupLabel(jobs: readonly FactoryJobView[]): string {
  return jobs.every(job => job.pr !== undefined) ? 'Pull requests ready' : 'Ready for you';
}

/** What to tell the user about a job of a folder without GitHub: where its branch is and what to run. */
export function localMergeHint(job: FactoryJobView): { text: string; command: string } {
  const branch = job.branch ?? `job/${job.id}`;
  return {
    text: `Branch ready: merge ${branch} into ${job.baseBranch} yourself (for example git merge ${branch} in the folder); the factory closes the job within 5 minutes after that.`,
    command: `git -C ${job.folder} merge --no-ff ${branch}`,
  };
}

/** Whether the user can send feedback for another build: a job that waits for them and still has its worktree. */
export function canFeedback(job: FactoryJobView): boolean {
  return job.worktree !== undefined && (job.stage === 'pr-ready' || job.stage === 'needs-human');
}

/** The merged jobs a project needs before it may merge alone. */
export const MERGES_NEEDED = 10;

/** The hint under merging alone, which waits for MERGES_NEEDED merged jobs, or null once it is open. */
export function mergeHint(mergedCount: number): string | null {
  return mergedCount < MERGES_NEEDED ? `After ${MERGES_NEEDED} merged jobs (now ${mergedCount}).` : null;
}

/** A cost in dollars: '$0.42', '<$0.01', '$0'. */
export function formatCost(usd: number): string {
  if (usd <= 0) return '$0';
  return usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

/** A count of tokens: '999', '1.2k', '12k', '2.5M'. */
export function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const [unit, letter] = count < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M'];
  return `${Number((count / unit).toFixed(1))}${letter}`;
}

/** `1.2k in, 300 out`. */
const tokensText = ({ input, output }: { input: number; output: number }): string => `${formatTokens(input)} in, ${formatTokens(output)} out`;

/** The tokens of the runs that are not measured, added up; undefined when none of them said. */
function unmeasuredTokens(runs: readonly StageRunRecord[]): { input: number; output: number } | undefined {
  const known = runs.flatMap(run => (run.costNotMeasured === true && run.tokens !== undefined ? [run.tokens] : []));
  if (known.length === 0) return undefined;
  return { input: known.reduce((sum, one) => sum + one.input, 0), output: known.reduce((sum, one) => sum + one.output, 0) };
}

/** What a run of a provider that reports no cost costs: not measured, with its tokens when they are known. Never $0. */
export function notMeasuredText(tokens: { input: number; output: number } | undefined): string {
  return tokens === undefined ? 'not measured' : `not measured (${tokensText(tokens)})`;
}

/** A job's total: its measured dollars, and "not measured" for the runs of a provider that reports no cost (never $0 for them). */
export function jobCostText(job: Pick<FactoryJobView, 'costUsd' | 'runs'>): string {
  const runs = job.runs ?? [];
  if (!runs.some(run => run.costNotMeasured === true)) return formatCost(job.costUsd);
  const rest = notMeasuredText(unmeasuredTokens(runs));
  return job.costUsd > 0 ? `${formatCost(job.costUsd)} + ${rest}` : rest;
}

/** How long ago: 'just now', '5m', '2h', '3d'. */
export function formatAge(iso: string, now: number | Date): string {
  const minutes = Math.floor((new Date(now).getTime() - time(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

const REVIEW_ORDER: readonly ReviewerRole[] = ['code', 'security', 'ux', 'ui'];

/** The verdict of each routed reviewer, in the order code, security, ux, ui. */
export function reviewChips(job: FactoryJobView): { role: ReviewerRole; state: ReviewState }[] {
  return REVIEW_ORDER.filter(role => job.reviewers[role] !== undefined).map(role => ({ role, state: job.reviews[role] ?? 'pending' }));
}

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/**
 * Why a new job is still in the queue when nothing else says so: the day's limit of jobs is used, or every slot is taken. A paused
 * project has its chip, and a job that waits for other jobs (it has a stage to resume) is held by them, not by the limits.
 */
export function queuedNote(
  job: Pick<FactoryJobView, 'stage' | 'resumeStage'>,
  state: { startedToday: number; running: number; paused: boolean; settings: Pick<FactorySettings, 'dailyJobs' | 'concurrency'> },
): string | null {
  if (job.stage !== 'queued' || job.resumeStage !== undefined || state.paused) return null;
  const { dailyJobs, concurrency } = state.settings;
  if (state.startedToday >= dailyJobs) return `Waiting: the daily limit of ${plural(dailyJobs, 'job')} is reached`;
  if (state.running >= concurrency) return `Waiting for a free slot: ${state.running} of ${concurrency} ${state.running === 1 ? 'job runs' : 'jobs run'}`;
  return null;
}
