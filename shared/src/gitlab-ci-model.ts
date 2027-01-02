// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's issues, pipelines and jobs, and a job's log as lines. Pure: no screen, no call.
import type { IssueEvent, IssueHead, IssueMessage, IssueRow, JobRow, PipelineRow } from './remote/dto-gitlab';
import { marksOf, factsOf, type IssueLine, type IssuePage, type IssueEntry } from './issues-model';

// --- Issues ---

type IssueAction = 'close' | 'reopen';

const ISSUE_ACTION_COPY: Record<IssueAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  close: { title: 'Close issue', text: 'It is closed. It can be reopened.', confirm: 'Close', destructive: true },
  reopen: { title: 'Reopen issue', text: 'It is open again.', confirm: 'Reopen' },
};

/** The one action an issue's button offers, when the account may do it. */
function issueAction(head: IssueHead): IssueAction | null {
  if (head.state === 'OPEN') return head.can.close ? 'close' : null;
  return head.can.reopen ? 'reopen' : null;
}

const EVENT_VERBS: Record<string, string> = {
  closed: 'closed this issue',
  reopened: 'reopened this issue',
  title: 'changed the title',
  description: 'changed the description',
  milestone: 'changed the milestone',
  assignee: 'changed the assignees',
  label: 'changed the labels',
  system: '',
  // The types the desktop's issues timeline words (issues/Timeline.tsx).
  renamed: 'changed the title',
  described: 'changed the description',
  locked: 'locked the discussion',
  unlocked: 'unlocked the discussion',
  confidential: 'made this issue confidential',
  public: 'made this issue visible to everyone',
  due: 'changed the due date to',
  undue: 'removed the due date',
  assigned: 'assigned',
  unassigned: 'unassigned',
  milestoned: 'changed the milestone to',
  demilestoned: 'removed the milestone',
  labeled: 'added a label',
  unlabeled: 'removed a label',
  referenced: 'mentioned this in',
};

/** One line for a system event: who, and what they did, in GitLab's words when it sent them. */
function issueEventLine(event: IssueEvent): string {
  const what = event.message || EVENT_VERBS[event.type] || event.type.replace(/[-_]/g, ' ');
  const renamed = event.type === 'renamed' && event.from && event.to ? ` from ${event.from} to ${event.to}` : '';
  const subject = event.subject ? ` ${event.subject}` : '';
  return `${event.actor} ${what}${renamed}${subject}`.trim();
}

/** A row of the issues as the app draws it (issues/model.ts). */
function gitlabLine(row: IssueRow): IssueLine {
  return {
    number: row.number,
    title: row.title,
    open: row.state === 'OPEN',
    author: row.author,
    at: row.updatedAt ?? row.createdAt,
    comments: row.comments,
    assignees: row.assignees.map((person) => person.login),
    labels: row.labels,
    confidential: row.confidential,
  };
}

function gitlabPage(head: IssueHead): IssuePage {
  const reference = head.reference || `#${head.number}`;
  return {
    number: head.number,
    title: head.title,
    url: head.url,
    open: head.state === 'OPEN',
    confidential: head.confidential,
    byline: `${reference} · ${head.message.author}`,
    marks: marksOf(head.locked && 'locked'),
    createdAt: head.createdAt,
    labels: head.labels,
    facts: factsOf(head.assignees, head.milestone?.title, head.dueDate),
    body: head.message.body,
  };
}

/** An entry of an issue's notes: GitLab's system notes are its events. */
function gitlabEntry(item: IssueMessage | IssueEvent, at: number): IssueEntry {
  if (item.kind === 'event') return { kind: 'event', key: `e${at}`, text: issueEventLine(item), at: item.createdAt };
  return {
    kind: 'comment',
    key: `m${item.id}`,
    byline: item.authorName || item.author,
    at: item.createdAt,
    marks: marksOf(item.editedAt && 'edited', item.internal && 'internal'),
    body: item.body,
    reactions: item.reactions.map((reaction) => `:${reaction.name}: ${reaction.count}`).join('  '),
  };
}

// --- Pipelines and jobs ---

type Bucket = 'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'skipped' | 'manual';

const BUCKETS: Record<string, Bucket> = {
  success: 'success',
  passed: 'success',
  failed: 'failed',
  running: 'running',
  preparing: 'running',
  canceling: 'running',
  created: 'pending',
  pending: 'pending',
  waiting_for_resource: 'pending',
  scheduled: 'pending',
  canceled: 'canceled',
  skipped: 'skipped',
  manual: 'manual',
};

function bucketOf(status: string): Bucket {
  return BUCKETS[status] ?? 'pending';
}

const WORDS: Record<string, string> = {
  success: 'Passed',
  failed: 'Failed',
  running: 'Running',
  pending: 'Pending',
  canceled: 'Canceled',
  canceling: 'Canceling',
  skipped: 'Skipped',
  manual: 'Manual',
  created: 'Created',
  waiting_for_resource: 'Waiting for a resource',
  preparing: 'Preparing',
  scheduled: 'Scheduled',
};

function statusWords(status: string): string {
  return WORDS[status] ?? (status ? status.replace(/_/g, ' ') : 'Unknown');
}

/** Whether a pipeline or a job is still going: read again until it is not. */
function isActive(status: string): boolean {
  return ['created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'canceling', 'scheduled'].includes(status);
}

/** When to read a pipeline, a job or a log again: every 5 s while it goes (a failed read too), never when it is over. */
function pollDelay(active: boolean, failed = false): number | false {
  return active || failed ? 5_000 : false;
}

/** "2h 3m", "4m 5s", "9s": seconds as GitLab's pages show them; empty when GitLab gave none. */
function durationText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  if (hours) return `${hours}h ${minutes}m`;
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`;
}

/** A pipeline's title: its name, else `#id` with the ref. */
function pipelineTitle(pipeline: Pick<PipelineRow, 'id' | 'name' | 'ref' | 'mrIid'>): string {
  const name = pipeline.name || (pipeline.mrIid ? `Merge request !${pipeline.mrIid}` : pipeline.ref);
  return `#${pipeline.id} ${name}`.trim();
}

type PipelineAction = 'retry' | 'cancel';

const PIPELINE_ACTION_COPY: Record<PipelineAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  retry: { title: 'Retry failed jobs', text: 'The jobs of the pipeline that failed run again.', confirm: 'Retry' },
  cancel: { title: 'Cancel pipeline', text: 'Its running and waiting jobs are cancelled.', confirm: 'Cancel pipeline', destructive: true },
};

/** What a pipeline's buttons offer: Cancel while it goes, Retry when something failed or was cancelled. */
function pipelineActions(pipeline: Pick<PipelineRow, 'status'>): PipelineAction[] {
  if (isActive(pipeline.status)) return ['cancel'];
  return ['failed', 'canceled'].includes(pipeline.status) ? ['retry'] : [];
}

type JobAction = 'retry-job' | 'cancel-job' | 'play-job';

const JOB_ACTION_COPY: Record<JobAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  'retry-job': { title: 'Run the job again', text: 'A new job is made from this one.', confirm: 'Run again' },
  'cancel-job': { title: 'Cancel job', text: 'The job is cancelled.', confirm: 'Cancel job', destructive: true },
  'play-job': { title: 'Run the job', text: 'The manual job starts now.', confirm: 'Run' },
};

/** What a job's buttons offer. */
function jobActions(job: Pick<JobRow, 'status'>): JobAction[] {
  if (job.status === 'manual') return ['play-job'];
  if (isActive(job.status)) return ['cancel-job'];
  return ['success', 'failed', 'canceled'].includes(job.status) ? ['retry-job'] : [];
}

/** Whether a pipeline or a job is over: a job then has a log to erase. */
function isFinished(status: string): boolean {
  return ['success', 'failed', 'canceled', 'skipped'].includes(status);
}

/** What cannot be undone, and what is asked before it. */
type Deletion = { title: string; text: string; confirm: string };

const deletePipelineAsk = (pipeline: Pick<PipelineRow, 'id' | 'iid'>): Deletion => ({
  title: 'Delete pipeline?',
  text: `Are you sure you want to permanently delete pipeline #${pipeline.iid ?? pipeline.id}, with its jobs, logs and artifacts? This cannot be undone.`,
  confirm: 'Yes, permanently delete this pipeline',
});
const ERASE_JOB_ASK: Deletion = { title: 'Erase job?', text: 'This removes the log and the artifacts of the job. This cannot be undone.', confirm: 'Yes, erase this job' };
const deleteArtifactsAsk = (job: Pick<JobRow, 'name'>): Deletion => ({ title: 'Delete artifacts?', text: `Delete the artifacts of ${job.name}? They cannot be recovered.`, confirm: 'Yes, delete the artifacts' });

// --- The filters of the pipelines ---

/** What the list of pipelines is narrowed by; '' narrows nothing. The branch or tag and the user name are typed. */
type PipelineFilters = { status: string; source: string; ref: string; username: string };

const NO_PIPELINE_FILTERS: Readonly<PipelineFilters> = { status: '', source: '', ref: '', username: '' };

/** The states and the sources the menus offer, in their order. */
const PIPELINE_STATUSES: readonly string[] = ['running', 'pending', 'success', 'failed', 'canceled', 'skipped', 'created', 'manual', 'scheduled', 'waiting_for_resource', 'preparing'];
const PIPELINE_SOURCES: readonly string[] = ['push', 'merge_request_event', 'web', 'schedule', 'api', 'trigger', 'pipeline', 'parent_pipeline', 'external'];

const SOURCES: Record<string, string | undefined> = {
  push: 'Push',
  web: 'Run from the web',
  trigger: 'Trigger',
  schedule: 'Schedule',
  api: 'API',
  external: 'External',
  pipeline: 'Another pipeline',
  chat: 'Chat',
  webide: 'Web IDE',
  merge_request_event: 'Merge request',
  parent_pipeline: 'Parent pipeline',
  external_pull_request_event: 'External pull request',
  security_orchestration_policy: 'Security policy',
};

/** What started a pipeline, in words. */
function sourceWords(source: string): string {
  const known = SOURCES[source];
  if (known) return known;
  const spaced = source.replace(/_/g, ' ').trim();
  return spaced ? spaced.charAt(0).toUpperCase() + spaced.slice(1) : 'Unknown';
}

type LogKind = 'plain' | 'command' | 'section' | 'error';
type LogLine = { text: string; kind: LogKind };

// eslint-disable-next-line no-control-regex -- the colour codes of a log start with the escape character, which is what is matched
const ANSI = /\x1b\[[0-9;?]*[A-Za-z]/g;
const SECTION_START = /^section_start:\d+:/;
const SECTION_END = /^section_end:\d+:/;
const FAILURE = /^(?:ERROR:|FATAL:|fatal:|Job failed)/;

const lastText = (parts: readonly string[]): string =>
  parts
    .filter((part) => part.trim() !== '')
    .pop()
    ?.trimEnd() ?? '';

function kindOf(text: string): LogKind {
  if (text.startsWith('$ ')) return 'command';
  return FAILURE.test(text) ? 'error' : 'plain';
}

/**
 * A job's log as lines: GitLab's colour codes taken out, a line redrawn with a carriage return (a progress bar) kept
 * as its last state, and the markers of sections (`section_start:…`, `section_end:…`) reduced to the title of the
 * section, a line of its own; the end markers go.
 */
function logLines(raw: string): LogLine[] {
  const lines: LogLine[] = [];
  for (const line of raw.split('\n')) {
    const parts = line.split('\r').map((part) => part.replace(ANSI, ''));
    const first = parts.slice(0, 1).join('');
    if (SECTION_END.test(first)) continue;
    if (SECTION_START.test(first)) {
      const title = lastText(parts.slice(1));
      if (title) lines.push({ text: title, kind: 'section' });
      continue;
    }
    const text = lastText(parts);
    lines.push({ text, kind: kindOf(text) });
  }
  return lines;
}

const GOING = ['preparing', 'running', 'canceling'];

/** A pipeline's job counts for its summary line: "12 jobs, 2 failed, 1 running, 3 waiting". */
function jobCounts(stages: readonly { jobs: readonly Pick<JobRow, 'status' | 'allowFailure'>[] }[]): string {
  const jobs = stages.flatMap((stage) => stage.jobs);
  const failed = jobs.filter((job) => job.status === 'failed' && !job.allowFailure).length;
  const running = jobs.filter((job) => GOING.includes(job.status)).length;
  // A job that is made but not started yet is waiting, not running (a pipeline queued behind a busy runner is "4 waiting").
  const waiting = jobs.filter((job) => isActive(job.status) && !GOING.includes(job.status)).length;
  const parts = [`${jobs.length} job${jobs.length === 1 ? '' : 's'}`];
  if (failed) parts.push(`${failed} failed`);
  if (running) parts.push(`${running} running`);
  if (waiting) parts.push(`${waiting} waiting`);
  return parts.join(', ');
}

const FAILURES: Record<string, string | undefined> = {
  script_failure: 'The job script failed.',
  runner_system_failure: 'The runner failed while it ran the job.',
  stuck_or_timeout_failure: 'The job got stuck, or it ran past its time limit.',
  job_execution_timeout: 'The job ran past its time limit.',
  missing_dependency_failure: 'A job this one needs did not finish.',
  runner_unsupported: 'No runner supports what the job asks for.',
  stale_schedule: 'The job was scheduled too long ago to run.',
  archived_failure: 'The job is archived.',
  unmet_prerequisites: 'The job could not start: something it needs is missing.',
  scheduler_failure: 'The scheduler failed to assign the job to a runner.',
  data_integrity_failure: 'GitLab found a problem with the data of the job.',
  forward_deployment_failure: 'A newer deployment already went out.',
};

/** Why a job failed, in words. */
function failureWords(reason: string): string {
  return FAILURES[reason] ?? `The job failed: ${reason.replace(/_/g, ' ')}.`;
}

export {
  isFinished,
  type Deletion,
  deletePipelineAsk,
  ERASE_JOB_ASK,
  deleteArtifactsAsk,
  type PipelineFilters,
  NO_PIPELINE_FILTERS,
  PIPELINE_STATUSES,
  PIPELINE_SOURCES,
  sourceWords,
  type IssueAction,
  ISSUE_ACTION_COPY,
  issueAction,
  issueEventLine,
  gitlabLine,
  gitlabPage,
  gitlabEntry,
  type Bucket,
  bucketOf,
  statusWords,
  isActive,
  pollDelay,
  durationText,
  pipelineTitle,
  type PipelineAction,
  PIPELINE_ACTION_COPY,
  pipelineActions,
  type JobAction,
  JOB_ACTION_COPY,
  jobActions,
  type LogKind,
  type LogLine,
  logLines,
  jobCounts,
  failureWords,
};
