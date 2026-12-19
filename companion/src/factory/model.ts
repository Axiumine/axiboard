// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type {
  FactoryAskAnswerDto,
  FactoryHumanReasonDto,
  FactoryJobDto,
  FactoryLevelDto,
  FactoryRemoteAction,
  FactoryReportDto,
  FactoryRunDto,
  FactoryStageDto,
  FactoryStateDto,
} from '@axiboard/shared/remote/dto-factory';

// What the Factory tab shows of a project's software factory (get-factory-state on the computer), and the requests
// its buttons send (factory-action). Pure: the tab (components/project/tabs/FactoryTab.tsx) only draws it.

export const STAGE_LABELS: Readonly<Record<FactoryStageDto, string>> = {
  queued: 'Queued',
  intake: 'Intake',
  'needs-info': 'Needs info',
  spec: 'Spec',
  build: 'Build',
  gate: 'Gate',
  review: 'Review',
  approve: 'Approve',
  merging: 'Merging',
  'pr-ready': 'PR ready',
  'needs-human': 'Needs you',
  merged: 'Merged',
  rejected: 'Rejected',
  stopped: 'Stopped',
};

export const LEVEL_LABELS: Readonly<Record<FactoryLevelDto, string>> = {
  spec: 'Approve the spec first',
  pr: 'To the pull request',
  merge: 'Merge when approved',
};

export const REASON_LABELS: Readonly<Record<FactoryHumanReasonDto, string>> = {
  'spec-review': 'Approve the spec',
  blocked: 'The builder is blocked',
  gate: 'The checks still fail',
  rounds: 'Reviews still want changes',
  escalation: 'A decision for you',
  merge: 'The merge failed',
  error: 'A stage failed to run',
  dependency: 'The job it depends on stopped',
  safety: 'Stopped for safety',
};

/** The groups of the jobs list, in the order of the pipeline. A job waiting for the user is in the inbox, not here. */
export const JOB_GROUPS: readonly { key: string; label: string; stages: readonly FactoryStageDto[] }[] = [
  { key: 'queued', label: 'Queued', stages: ['queued'] },
  { key: 'intake', label: 'Intake', stages: ['intake'] },
  { key: 'spec', label: 'Spec', stages: ['spec'] },
  { key: 'build', label: 'Build', stages: ['build', 'gate'] },
  { key: 'review', label: 'Review', stages: ['review', 'approve'] },
  { key: 'pr', label: 'PR ready', stages: ['pr-ready', 'merging'] },
  { key: 'done', label: 'Done', stages: ['merged', 'rejected', 'stopped'] },
];

/** How many finished jobs the list shows: the last ones. */
export const DONE_SHOWN = 10;

const INBOX_STAGES: readonly FactoryStageDto[] = ['needs-info', 'needs-human'];
const FINAL_STAGES: readonly FactoryStageDto[] = ['merged', 'rejected', 'stopped'];

const time = (iso: string): number => Date.parse(iso);

/** The jobs that wait for the user (a question or a decision), the oldest first. */
export function inboxOf(jobs: readonly FactoryJobDto[]): FactoryJobDto[] {
  return jobs.filter((job) => INBOX_STAGES.includes(job.stage)).sort((a, b) => time(a.updatedAt) - time(b.updatedAt));
}

export type JobGroup = { key: string; label: string; jobs: FactoryJobDto[]; more: number };

/** The jobs not in the inbox, by stage group (the last updated first); a group with no job is left out. */
export function groupsOf(jobs: readonly FactoryJobDto[]): JobGroup[] {
  return JOB_GROUPS.map((group) => {
    const all = jobs.filter((job) => group.stages.includes(job.stage)).sort((a, b) => time(b.updatedAt) - time(a.updatedAt));
    const shown = group.key === 'done' ? all.slice(0, DONE_SHOWN) : all;
    return { key: group.key, label: group.label, jobs: shown, more: all.length - shown.length };
  }).filter((group) => group.jobs.length > 0);
}

/** What the user can do to a job from the phone. 'text' ones ask for words first. */
export type JobAction = 'answer' | 'feedback' | 'reject' | 'approve-spec' | 'retry';

export const ACTION_LABELS: Readonly<Record<JobAction, string>> = {
  answer: 'Answer',
  feedback: 'Send feedback',
  reject: 'Reject',
  'approve-spec': 'Approve the spec',
  retry: 'Retry',
};

/** The actions a job offers, the first being the one that moves it on. Merging is the computer's. */
export function actionsOf(job: Pick<FactoryJobDto, 'stage' | 'humanReason'>): JobAction[] {
  switch (job.stage) {
    case 'needs-info':
      return ['answer', 'reject'];
    case 'needs-human':
      if (job.humanReason === 'spec-review') return ['approve-spec', 'feedback', 'reject'];
      return job.humanReason === 'error' ? ['retry', 'feedback', 'reject'] : ['feedback', 'reject'];
    case 'pr-ready':
      return ['feedback'];
    case 'stopped':
      return ['retry', 'reject'];
    default:
      return [];
  }
}

/** Whether the action takes words from the user: an answer, feedback, or a reason (which may stay empty). */
export const takesText = (action: JobAction): boolean => action === 'answer' || action === 'feedback' || action === 'reject';

/** The request for an action on a job; `text` is what the user wrote. It names the stage the phone saw. */
export function requestFor(job: Pick<FactoryJobDto, 'id' | 'stage'>, action: JobAction, text = ''): FactoryRemoteAction {
  const stage = job.stage;
  switch (action) {
    case 'answer':
    case 'feedback':
      return { op: 'job', jobId: job.id, action: { op: action, text }, stage };
    case 'reject':
      return { op: 'job', jobId: job.id, action: { op: 'reject', reason: text }, stage };
    default:
      return { op: 'job', jobId: job.id, action: { op: action }, stage };
  }
}

/** Pause or resume. */
export const pauseRequest = (on: boolean): FactoryRemoteAction => ({ op: 'pause', on });

export const STOP_ALL: FactoryRemoteAction = { op: 'stop-all' };

/** Whether Stop all has anything to stop: a job that is not final. */
export function canStopAll(jobs: readonly FactoryJobDto[]): boolean {
  return jobs.some((job) => !FINAL_STAGES.includes(job.stage));
}

/** A cost in dollars: '$0.42', '<$0.01', '$0'. */
export function formatCost(usd: number): string {
  if (usd <= 0) return '$0';
  return usd < 0.01 ? '<$0.01' : `$${usd.toFixed(2)}`;
}

/** A count of tokens: '999', '1.2k', '12k', '2.5M'. */
function formatTokens(count: number): string {
  if (count < 1000) return String(count);
  const [unit, letter] = count < 1_000_000 ? [1000, 'k'] : [1_000_000, 'M'];
  return `${Number((count / unit).toFixed(1))}${letter}`;
}

/** What the runs of a provider that reports no cost (Codex) add up to: 'not measured', with the tokens the runs read. */
function notMeasuredText(runs: readonly FactoryRunDto[]): string {
  const known = runs.flatMap((run) => (run.costNotMeasured === true && run.tokens !== undefined ? [run.tokens] : []));
  if (known.length === 0) return 'not measured';
  const input = known.reduce((sum, one) => sum + one.input, 0);
  const output = known.reduce((sum, one) => sum + one.output, 0);
  return `not measured (${formatTokens(input)} in, ${formatTokens(output)} out)`;
}

/** A job's cost: its measured dollars, and "not measured" for the runs of a provider that reports no cost (never $0 for them). */
function costText(job: Pick<FactoryJobDto, 'costUsd' | 'runs'>): string {
  const runs = job.runs ?? [];
  if (!runs.some((run) => run.costNotMeasured === true)) return formatCost(job.costUsd);
  return job.costUsd > 0 ? `${formatCost(job.costUsd)} + ${notMeasuredText(runs)}` : notMeasuredText(runs);
}

/** How long ago: 'just now', '5m', '2h', '3d'. */
export function formatAge(iso: string, now: number): string {
  const minutes = Math.floor((now - time(iso)) / 60000);
  if (!Number.isFinite(minutes) || minutes < 1) return 'just now';
  if (minutes < 60) return `${minutes}m`;
  const hours = Math.floor(minutes / 60);
  return hours < 24 ? `${hours}h` : `${Math.floor(hours / 24)}d`;
}

/** The line under a job's title: its stage, round, cost and age. */
export function jobLine(job: FactoryJobDto, now: number): string {
  const parts = [STAGE_LABELS[job.stage]];
  if (job.round > 0) parts.push(`round ${job.round} of ${job.roundLimit}`);
  parts.push(costText(job), formatAge(job.updatedAt, now));
  return parts.join(' · ');
}

/** What the job asks of the user: the reason, then its question. */
export function askOf(job: Pick<FactoryJobDto, 'humanReason' | 'question' | 'error'>): string[] {
  const lines: string[] = [];
  if (job.humanReason) lines.push(REASON_LABELS[job.humanReason]);
  if (job.question) lines.push(job.question);
  if (job.error && !job.question) lines.push(job.error);
  return lines;
}

/** What the user confirms before a proposal of Ask the factory is sent: the engine's description of the action, never the judge's label. */
export function proposalConfirmation(proposal: NonNullable<FactoryAskAnswerDto['proposal']>): { title: string; message: string } {
  return { title: 'Run this action?', message: proposal.description };
}

/** The factory's own state, in a line: off, paused, or how many jobs run. */
export function stateLine(state: Pick<FactoryStateDto, 'enabled' | 'paused' | 'running' | 'concurrency' | 'quota'>): string {
  if (!state.enabled) return 'Off for this project';
  if (state.paused) return 'Paused';
  if (state.quota?.pausedBy === 'quota') return 'Waiting for the usage window';
  if (state.quota?.pausedBy === 'unreadable') return 'Waiting: the usage cannot be read';
  return state.running > 0 ? `Running ${state.running} of ${state.concurrency}` : 'Idle';
}

/** The autopilot, read only: it is switched on the computer. */
export const autopilotLine = (autopilot: boolean): string => (autopilot ? 'Autopilot: on' : 'Autopilot: off') + ' (set on the computer)';

/** The morning report as lines, each with how many jobs and the titles; empty when nothing happened. */
export function reportLines(report: FactoryReportDto | undefined): string[] {
  if (!report) return [];
  const group = (label: string, entries: readonly { title: string }[]) => (entries.length ? [`${label}: ${entries.map((entry) => entry.title).join(', ')}`] : []);
  return [
    ...group('Merged', report.merged),
    ...group('PR ready', report.prReady),
    ...group('Needs you', report.needsYou),
    ...group('Stopped', report.stopped),
    ...group('Decided alone', report.decided),
  ];
}
