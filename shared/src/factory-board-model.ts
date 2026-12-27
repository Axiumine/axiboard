// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Factory tab's pure helpers: which board column a job is in, who needs the
// user, and the short texts of a card. The desktop's tab and the phone's read the same ones, each from its own job: a job of the
// state (FactoryJobView) or a job of what the phone reads (FactoryJobDto, shared/src/remote/dto-factory.ts), which holds the same
// facts under other names (a pull request is `pr` or `prNumber`, the work item's key is `item.key` or `itemKey`).
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { FactorySettings, FactorySource, FactoryStage, ReviewerRole, ReviewState } from './factory-types';
import { SOURCE_LABELS, STAGE_LABELS, autonomyLabel } from './factory-labels';

/** What the rules of a stage's name read of a job. */
interface JobStage {
  stage: FactoryStage;
  pr?: unknown;
  prNumber?: number;
}

/** What the rules of a column read of a job: its stage, and when it last changed. */
interface DatedJob extends JobStage {
  updatedAt: string;
}

/** Whether the job has a pull request, in either shape. */
const hasPr = (job: Pick<JobStage, 'pr' | 'prNumber'>): boolean => job.pr !== undefined || job.prNumber !== undefined;

interface BoardColumn {
  key: string;
  label: string;
  stages: readonly FactoryStage[];
}

/** The board's columns, left to right. needs-info and needs-human are in the inbox, not here. */
const BOARD_COLUMNS: readonly BoardColumn[] = [
  { key: 'queued', label: 'Queued', stages: ['queued'] },
  { key: 'intake', label: 'Intake', stages: ['intake'] },
  { key: 'spec', label: 'Spec', stages: ['spec'] },
  { key: 'build', label: 'Build', stages: ['build', 'gate'] },
  { key: 'review', label: 'Review', stages: ['review', 'approve'] },
  { key: 'pr', label: 'PR ready', stages: ['pr-ready', 'merging'] },
  { key: 'done', label: 'Done', stages: ['merged', 'rejected', 'stopped'] },
];

interface ColumnJobs<J extends DatedJob = DatedJob> extends BoardColumn {
  jobs: J[];
}

const time = (iso: string): number => Date.parse(iso);

/** The jobs of each column, the last updated first. */
function columnsOf<J extends DatedJob>(jobs: readonly J[]): ColumnJobs<J>[] {
  return BOARD_COLUMNS.map((column) => {
    const inColumn = jobs.filter((job) => column.stages.includes(job.stage)).sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
    // The column of the jobs that are ready is about branches when all of its jobs wait for a merge by hand.
    const local = inColumn.length > 0 && inColumn.every(isLocalReady);
    return { ...column, label: local ? LOCAL_READY_LABEL : column.label, jobs: inColumn };
  });
}

/** The jobs that wait for the user (a question or a decision), the oldest first. */
function needsYou<J extends DatedJob>(jobs: readonly J[]): J[] {
  return jobs.filter((job) => job.stage === 'needs-info' || job.stage === 'needs-human').sort((a, b) => time(a.updatedAt) - time(b.updatedAt));
}

/** The jobs whose pull request (or branch) waits for the user's review, the oldest first. */
function prReady<J extends DatedJob>(jobs: readonly J[]): J[] {
  return jobs.filter((job) => job.stage === 'pr-ready').sort((a, b) => time(a.updatedAt) - time(b.updatedAt));
}

/** A job in one of these stages is over: it blocks nothing and its work item may run again. */
const FINAL_STAGES: readonly FactoryStage[] = ['merged', 'rejected', 'stopped'];

/** The stage of the job each work item key is in now, for the jobs that are not over (a finished job does not block a new run). */
function busyKeys(jobs: readonly { stage: FactoryStage; item?: { key: string }; itemKey?: string }[]): ReadonlyMap<string, FactoryStage> {
  const busy = new Map<string, FactoryStage>();
  for (const job of jobs) {
    const key = job.item?.key ?? job.itemKey;
    if (key !== undefined && !FINAL_STAGES.includes(job.stage) && !busy.has(key)) busy.set(key, job.stage);
  }
  return busy;
}

/** A job that waits for a merge by hand: ready, with no pull request (a folder without GitHub). */
function isLocalReady(job: JobStage): boolean {
  return job.stage === 'pr-ready' && !hasPr(job);
}

/** What a job that waits for a merge by hand is called, where a pull request would be named. */
const LOCAL_READY_LABEL = 'Branch ready';

/** The stage of a job as the user reads it: a job with no pull request is not "PR ready". */
function stageLabelOf(job: JobStage): string {
  return isLocalReady(job) ? LOCAL_READY_LABEL : STAGE_LABELS[job.stage];
}

/** The title of a group of jobs that wait for the user's review: pull requests, or "Ready for you" when one of them has none. */
function readyGroupLabel(jobs: readonly JobStage[]): string {
  return jobs.every(hasPr) ? 'Pull requests ready' : 'Ready for you';
}

/** What to tell the user about a job of a folder without GitHub: where its branch is and what to run. */
function localMergeHint(job: { id: string; branch?: string; baseBranch?: string; folder?: string }): { text: string; command: string } {
  const branch = job.branch ?? `job/${job.id}`;
  const into = job.baseBranch === undefined ? 'its base branch' : job.baseBranch;
  return {
    text: `Branch ready: merge ${branch} into ${into} yourself (for example git merge ${branch} in the folder); the factory closes the job within 5 minutes after that.`,
    command: job.folder === undefined ? `git merge --no-ff ${branch}` : `git -C ${job.folder} merge --no-ff ${branch}`,
  };
}

/** Whether the user can send feedback for another build: a job that waits for them and still has its worktree. */
function canFeedback(job: { stage: FactoryStage; worktree?: string; hasWorktree?: boolean }): boolean {
  return (job.worktree !== undefined || job.hasWorktree === true) && (job.stage === 'pr-ready' || job.stage === 'needs-human');
}

/** A cost in dollars: '$0.42', '<$0.01', '$0'. */
function formatCost(usd: number): string {
  if (usd <= 0) return '$0';
  return usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

/** A count of tokens: '999', '1.2k', '12k', '2.5M'. */
function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const [unit, letter] = count < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M'];
  return `${Number((count / unit).toFixed(1))}${letter}`;
}

/** `1.2k in, 300 out`. */
const tokensText = ({ input, output }: { input: number; output: number }): string => `${formatTokens(input)} in, ${formatTokens(output)} out`;

/** The tokens of the runs that are not measured, added up; undefined when none of them said. */
function unmeasuredTokens(runs: readonly RunCost[]): { input: number; output: number } | undefined {
  const known = runs.flatMap((run) => (run.costNotMeasured === true && run.tokens !== undefined ? [run.tokens] : []));
  if (known.length === 0) return undefined;
  return { input: known.reduce((sum, one) => sum + one.input, 0), output: known.reduce((sum, one) => sum + one.output, 0) };
}

/** What the text of a cost reads of a run. */
interface RunCost {
  costUsd: number;
  costNotMeasured?: true;
  tokens?: { input: number; output: number };
}

/** What a run of a provider that reports no cost costs: not measured, with its tokens when they are known. Never $0. */
function notMeasuredText(tokens: { input: number; output: number } | undefined): string {
  return tokens === undefined ? 'not measured' : `not measured (${tokensText(tokens)})`;
}

/** A job's total: its measured dollars, and "not measured" for the runs of a provider that reports no cost (never $0 for them). */
function jobCostText(job: { costUsd: number; runs?: readonly RunCost[] }): string {
  const runs = job.runs ?? [];
  if (!runs.some((run) => run.costNotMeasured === true)) return formatCost(job.costUsd);
  const rest = notMeasuredText(unmeasuredTokens(runs));
  return job.costUsd > 0 ? `${formatCost(job.costUsd)} + ${rest}` : rest;
}

/** A run's cost: '$0.42', 'estimate' beside it when it was worked out and not billed, and 'not measured' (never $0) for a provider that reports none. */
function runCostText(run: RunCost & { costEstimated?: boolean }): string {
  if (run.costNotMeasured === true) return notMeasuredText(run.tokens);
  return run.costEstimated === true ? `${formatCost(run.costUsd)} (estimate)` : formatCost(run.costUsd);
}

/** How long ago: 'just now', '5m', '2h', '3d'. */
function formatAge(iso: string, now: number | Date): string {
  const minutes = Math.floor((new Date(now).getTime() - time(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

const REVIEW_ORDER: readonly ReviewerRole[] = ['code', 'security', 'ux', 'ui'];

/** The verdict of each routed reviewer, in the order code, security, ux, ui. */
function reviewChips(job: { reviewers?: Partial<Record<ReviewerRole, unknown>>; reviews: Partial<Record<ReviewerRole, ReviewState>> }): { role: ReviewerRole; state: ReviewState }[] {
  return REVIEW_ORDER.filter((role) => job.reviewers?.[role] !== undefined).map((role) => ({ role, state: job.reviews[role] ?? 'pending' }));
}

/**
 * The jobs of the report that still wait for the user. The report is the one the tab had when it opened, kept as it was: a job
 * that has moved on since (answered, approved, rejected, stopped) no longer needs anyone. A job the page does not know is kept.
 */
function stillWaiting<R extends { jobId: string }>(rows: readonly R[], jobs: readonly (DatedJob & { id: string })[]): R[] {
  const waiting = new Set(needsYou(jobs).map((job) => job.id));
  const known = new Set(jobs.map((job) => job.id));
  return rows.filter((row) => waiting.has(row.jobId) || !known.has(row.jobId));
}

/** `issue:<number>`: the key the factory gives an issue. */
const issueKey = (number: number): string => `issue:${number}`;

/**
 * The factory's key of an issue of a repository, when the factory could take it up from there: the factory is on, the issue is one
 * of the repository it reads its issues from (the project's default folder), and no job works on it. The Start menu of the issue
 * then offers "Build with the factory" for that key.
 */
function issueKeyOf(factory: { enabled: boolean; defaultFolder: string | null; jobs: readonly { stage: FactoryStage; item?: { key: string }; itemKey?: string }[] } | null, repoPath: string, number: number): string | null {
  if (!factory?.enabled || factory.defaultFolder !== repoPath) return null;
  const key = issueKey(number);
  return busyKeys(factory.jobs).has(key) ? null : key;
}

/** How many jobs wait for the user: a question, a decision, or a branch or pull request to merge. The label of the tab shows it. */
function waitingCount(jobs: readonly DatedJob[]): number {
  return needsYou(jobs).length + prReady(jobs).length;
}

/** The title of the count on the tab's label. */
const WAITING_TITLE = 'Jobs that need you';

/** The Overview's Factory card: how many jobs need the user and how many pull requests are ready. */
function factoryCardText(jobs: readonly DatedJob[]): string {
  return `Factory: ${needsYou(jobs).length} need you, ${prReady(jobs).length} ready`;
}

/** What a work item key is when a job has it: the desktop's job holds the item, the phone's holds only the key. */
type KeyedJob = { stage: FactoryStage; item?: { key: string }; itemKey?: string };

const keyOfJob = (job: KeyedJob): string | undefined => job.item?.key ?? job.itemKey;

/** The job that works on a work item, when it is not over. */
function openJobOf<J extends KeyedJob>(jobs: readonly J[], key: string): J | undefined {
  return jobs.find((job) => keyOfJob(job) === key && !FINAL_STAGES.includes(job.stage));
}

/** The title of the chip a row shows while a job works on its item. */
const markChipTitle = (stageLabel: string): string => `The factory works on this: ${stageLabel}`;

/** The title of the mark of a row, ticked or not. */
const markTitle = (marked: boolean): string => (marked ? 'Marked for the factory' : 'Mark for the factory');

/** The pull request of a job in either shape, with its address when there is one. */
function prOfJob(job: { pr?: { number: number; url: string }; prNumber?: number; prUrl?: string }): { number: number; url?: string } | undefined {
  if (job.pr !== undefined) return job.pr;
  if (job.prNumber === undefined) return undefined;
  return job.prUrl === undefined ? { number: job.prNumber } : { number: job.prNumber, url: job.prUrl };
}

/** A job and the folder it works in, for the banner over a pull request. */
interface PrJob extends KeyedJob {
  pr?: { number: number; url: string };
  prNumber?: number;
  prUrl?: string;
  folder?: string;
}

/** The job whose pull request this is: the same number, in the same repository (its address, or its folder). */
function jobOfPr<J extends PrJob>(jobs: readonly J[], { repoPath, pr }: { repoPath: string; pr: { number: number; url?: string } }): J | undefined {
  return jobs.find((job) => {
    const own = prOfJob(job);
    return own?.number === pr.number && (job.folder === repoPath || (pr.url !== undefined && own.url === pr.url));
  });
}

/** The words of the banner over a pull request the factory made, and of its buttons. */
const BANNER_LABELS = { open: 'Open the job', feedback: 'Send feedback', reject: 'Reject' } as const;

const bannerText = (title: string): string => `Made by the factory for ${title}`;

/** The first line of a work item that has a number: an issue is "Issue #12". */
const sourceLine = (source: FactorySource, id: string | undefined): string => (source === 'issue' && id ? `${SOURCE_LABELS[source]} #${id}` : SOURCE_LABELS[source]);

/** The number of an issue from the key of its work item (`issue:12`), or undefined for another key. */
function issueNumberOf(key: string | undefined): string | undefined {
  return key?.startsWith('issue:') ? key.slice('issue:'.length) : undefined;
}

/** The longest a rejection's reason is shown on a card. */
const REASON_MAX = 100;

/** Why a job was rejected, on one line (the whole reason is in the title and the job's panel). */
function clipReason(reason: string): string {
  const line = reason.replace(/\s+/g, ' ').trim();
  return line.length > REASON_MAX ? `${line.slice(0, REASON_MAX - 1)}…` : line;
}

/** The reason a rejected job was rejected with, or null for any other job (the question field holds it). */
const rejectedReason = (job: { stage: FactoryStage; question?: string }): string | null => (job.stage === 'rejected' && job.question ? job.question : null);

/** One chip of a card: a gate or a reviewer's verdict, with the tone it is drawn in. */
interface CardChip {
  key: string;
  text: string;
  /** The words the style is named by: pass, fail, changes or pending. */
  tone: string;
  kind: 'gate' | 'review';
}

/** The gate and the reviewers' verdicts of a card, in order. */
function cardChips(job: { gate?: 'PASS' | 'FAIL'; reviewers?: Partial<Record<ReviewerRole, unknown>>; reviews: Partial<Record<ReviewerRole, ReviewState>> }): CardChip[] {
  const gate: CardChip[] = job.gate ? [{ key: 'gate', text: `Gate ${job.gate}`, tone: job.gate.toLowerCase(), kind: 'gate' }] : [];
  return [...gate, ...reviewChips(job).map(({ role, state }) => ({ key: role, text: `${role} ${state}`, tone: state.toLowerCase(), kind: 'review' as const }))];
}

/** The risk and the round of a card, as words. */
function cardNotes(job: { risk?: string; round: number; roundLimit: number }): { risk: string | null; round: string | null } {
  return { risk: job.risk ? `Risk ${job.risk}` : null, round: job.round >= 1 ? `Round ${job.round}/${job.roundLimit}` : null };
}

/** The groups of a report ("While you were away") with their rows: what the user reads of what the factory did alone. */
const REPORT_TITLE = 'While you were away';
const REPORT_SEEN = 'Got it';

/** The step down from merging alone offered with the report, or null when the project does not merge alone. */
const superviseLabel = (level: string): string | null => (level === 'merge' ? `Switch to ${autonomyLabel('pr')}` : null);

interface ReportRow {
  jobId: string;
  title: string;
  note?: string;
}

interface ReportGroup {
  label: string;
  rows: ReportRow[];
  /** The rows are not jobs: their number says nothing. */
  uncounted?: true;
}

/** What the jobs of the last 30 days took, a row for each measure; `jobId` is the name of the row. */
function measureRows(measures: { jobs: number; rounds: number; interventions: number; costUsd?: number } | undefined): ReportRow[] {
  if (measures === undefined) return [];
  const { jobs, rounds, interventions, costUsd } = measures;
  return [
    { jobId: 'jobs', title: 'Jobs that ended', note: String(jobs) },
    { jobId: 'rounds', title: 'Rounds for each', note: rounds.toFixed(1) },
    { jobId: 'interventions', title: 'Times you stepped in, for each', note: interventions.toFixed(1) },
    ...(costUsd === undefined ? [] : [{ jobId: 'cost', title: 'Cost of each', note: formatCost(costUsd) }]),
  ];
}

/** The groups of the report, each with its rows; the ready ones are named by the jobs now, and the ones that wait only while they do. */
function reportGroups(
  report: {
    merged: readonly ReportRow[];
    prReady: readonly ReportRow[];
    needsYou: readonly ReportRow[];
    stopped: readonly { jobId: string; title: string; why: string }[];
    decided: readonly { jobId: string; title: string; decision: string }[];
    recovered?: readonly { jobId: string; title: string; why: string }[];
    measures?: { jobs: number; rounds: number; interventions: number; costUsd?: number };
  },
  jobs: readonly (DatedJob & { id: string })[],
): ReportGroup[] {
  const ready = readyGroupLabel(report.prReady.flatMap((row) => jobs.filter((job) => job.id === row.jobId)));
  const groups: ReportGroup[] = [
    { label: 'Merged', rows: [...report.merged] },
    { label: ready, rows: [...report.prReady] },
    { label: 'Needs you', rows: stillWaiting(report.needsYou, jobs) },
    { label: 'Stopped', rows: report.stopped.map(({ jobId, title, why }) => ({ jobId, title, note: why })) },
    { label: 'Decided alone', rows: report.decided.map(({ jobId, title, decision }) => ({ jobId, title, note: decision })) },
    { label: 'Went on by itself', rows: (report.recovered ?? []).map(({ jobId, title, why }) => ({ jobId, title, note: why })) },
    { label: 'Last 30 days', rows: measureRows(report.measures), uncounted: true },
  ];
  return groups.filter((group) => group.rows.length > 0);
}

/** What the board and the Gantt view say when the project has no job. */
const NO_JOBS = 'No jobs yet. Choose work with Run the queue.';

const plural = (count: number, word: string): string => `${count} ${word}${count === 1 ? '' : 's'}`;

/** What a job waits for outside the factory, as the board says it. */
function outsideNote({ stage, waitsFor, baseBranch }: { stage: FactoryStage; waitsFor?: 'base' | 'checks' | 'queue'; baseBranch?: string }): string | null {
  // A job that ended and whose commit the merge queue did not let go.
  if (waitsFor === 'queue' && FINAL_STAGES.includes(stage)) return 'The merge queue still holds its commit: it may land';
  if (waitsFor === 'checks') return 'Waiting for the checks of the pull request';
  if (waitsFor === 'queue') return 'Waiting in the merge queue';
  return waitsFor === 'base' ? `Waiting: the checks fail on ${baseBranch ?? 'the base branch'} itself` : null;
}

/**
 * Why a job does not go on: what it waits for outside the factory, or why a new one is still in the queue when nothing else says so: the day's limit of jobs is used, or every slot is taken. A paused
 * project has its chip, and a job that waits for other jobs (it has a stage to resume) is held by them, not by the limits.
 */
function queuedNote(job: { stage: FactoryStage; resumeStage?: FactoryStage; waitsFor?: 'base' | 'checks' | 'queue'; baseBranch?: string }, state: { startedToday: number; running: number; paused: boolean; settings: Pick<FactorySettings, 'dailyJobs' | 'concurrency'> }): string | null {
  const outside = outsideNote(job);
  if (outside !== null) return outside;
  if (job.stage !== 'queued' || job.resumeStage !== undefined || state.paused) return null;
  const { dailyJobs, concurrency } = state.settings;
  if (state.startedToday >= dailyJobs) return `Waiting: the daily limit of ${plural(dailyJobs, 'job')} is reached`;
  if (state.running >= concurrency) return `Waiting for a free slot: ${state.running} of ${concurrency} ${state.running === 1 ? 'job runs' : 'jobs run'}`;
  return null;
}

export {
  BOARD_COLUMNS,
  columnsOf,
  needsYou,
  prReady,
  FINAL_STAGES,
  busyKeys,
  isLocalReady,
  LOCAL_READY_LABEL,
  stageLabelOf,
  readyGroupLabel,
  localMergeHint,
  canFeedback,
  hasPr,
  issueKeyOf,
  formatCost,
  formatTokens,
  notMeasuredText,
  jobCostText,
  formatAge,
  reviewChips,
  queuedNote,
  runCostText,
  stillWaiting,
  waitingCount,
  NO_JOBS,
  WAITING_TITLE,
  factoryCardText,
  openJobOf,
  markChipTitle,
  markTitle,
  prOfJob,
  jobOfPr,
  BANNER_LABELS,
  bannerText,
  sourceLine,
  issueNumberOf,
  clipReason,
  rejectedReason,
  cardChips,
  cardNotes,
  REPORT_TITLE,
  REPORT_SEEN,
  superviseLabel,
  reportGroups,
};
export type { BoardColumn, CardChip, ColumnJobs, DatedJob, JobStage, ReportGroup, ReportRow };
