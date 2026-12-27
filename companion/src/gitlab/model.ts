// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The GitLab view of the Git tab, as the desktop's GitLab views (merge requests, issues, pipelines) but smaller:
// what the computer answers (src/main/gitlab/, through glab; its types are @axiboard/shared/remote/dto-gitlab)
// and the rules of the lists, the actions and the log. Pure: no screen, no call.

import type { GitlabFailure, IssueEvent, IssueHead, IssueMessage, IssueRow, JobRow, MergeRequestAnswer, MergeRequestHead, MergeRequestRow, MrApprovals, MrTimelineItem, PipelineRow, StatusAnswer } from '@axiboard/shared/remote/dto-gitlab';

import { factsOf, marksOf, type IssueEntry, type IssueLine, type IssuePage, type RepoRef } from '@/issues/model';
import type { Notice } from '@/issues/notices';

export type {
  GitlabFailure,
  IssueAnswer,
  IssueEditAnswer,
  IssueEvent,
  IssueHead,
  IssueMessage,
  IssueRow,
  IssuesAnswer,
  JobAnswer,
  JobLogAnswer,
  JobRow,
  MergeRequestAnswer,
  MergeRequestEditAnswer,
  MergeRequestHead,
  MergeRequestRow,
  MergeRequestsAnswer,
  MrApprovals,
  MrCommit,
  MrFile,
  MrLabel,
  MrNote,
  MrPerson,
  MrPipeline,
  MrTimelineItem,
  PipelineAnswer,
  PipelineRow,
  PipelineStage,
  PipelinesAnswer,
  PipelinesEditAnswer,
  CiFileAnswer,
  PipelineSchedule,
  PipelinesManageAnswer,
  PipelinesSection,
  ProjectDeployment,
  ProjectEnvironment,
  ProjectRunner,
  RunFormAnswer,
  RunVariable,
  StatusAnswer,
} from '@axiboard/shared/remote/dto-gitlab';

export type GitlabRef = RepoRef;

const GITLAB_VIEWS = ['mrs', 'issues', 'pipelines'] as const;
export type GitlabView = (typeof GITLAB_VIEWS)[number];

/** The view a saved value names, else the first. */
export function parseGitlabView(value: unknown): GitlabView {
  return GITLAB_VIEWS.find((view) => view === value) ?? 'mrs';
}

// --- What the tab can show of a folder ---

/** Whether a folder is on GitLab (signed in or not), for a computer that does not tell the services itself. Not while unknown, or without glab. */
export function gitlabOffered(status: StatusAnswer | undefined): boolean {
  return !!status && 'state' in status && (status.state === 'ready' || status.state === 'signed-out');
}

/** What to say instead of the lists when the folder has no GitLab to show; null when it has. */
export function statusProblem(status: StatusAnswer | undefined): { title: string; text: string } | null {
  if (!status) return null;
  if (!('state' in status)) return { title: errorTitle(status.code), text: status.error || 'GitLab could not be read.' };
  switch (status.state) {
    case 'ready':
      return null;
    case 'glab-missing':
      return { title: 'GitLab CLI missing', text: status.error };
    case 'no-project':
      return { title: 'No GitLab remote', text: 'This repository has no GitLab remote.' };
    case 'signed-out':
      return { title: 'Not signed in', text: status.error };
    default:
      return { title: errorTitle(status.code), text: status.error };
  }
}

const ERROR_TITLES: Record<string, string> = {
  'glab-missing': 'GitLab CLI missing',
  'glab-auth': 'Not signed in to GitLab',
  'no-project': 'No GitLab remote',
  'not-found': 'Not found',
  forbidden: 'Not allowed',
  'rate-limited': 'GitLab is limiting requests',
  network: 'Cannot reach GitLab',
  conflict: 'Changed meanwhile',
  stale: 'Changed meanwhile',
  'not-allowed': 'GitLab cannot do that now',
};

export function errorTitle(code: string | undefined): string {
  return (code && ERROR_TITLES[code]) || 'GitLab did not answer';
}

/** The words for a failed answer: its error, else `fallback`. */
export function failureText(answer: GitlabFailure | undefined, fallback: string): string {
  return answer?.error || fallback;
}

/** A GitLab page address the phone may open (https only), else null. */
export function webAddress(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
}

/** A label's colour as a style value: GitLab's six hex digits, else none. */
export function labelColor(color: string): string | null {
  return /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : null;
}

// --- What happened: the line over the list ---

/** The notice for an answer to a change: what GitLab said, or `done`; for a failure, its error, or `failed`. */
export function noticeOf(answer: { ok?: boolean; error?: string; message?: string }, done: string, failed: string): Notice {
  return answer.ok ? { kind: 'ok', text: answer.message || done } : { kind: 'error', text: answer.error || failed };
}

// --- Merge requests ---

export type MrKind = 'open' | 'draft' | 'merged' | 'closed';

export function mrKind(row: Pick<MergeRequestRow, 'state' | 'draft'>): MrKind {
  if (row.state === 'merged') return 'merged';
  if (row.state === 'closed' || row.state === 'locked') return 'closed';
  return row.draft ? 'draft' : 'open';
}

export const MR_STATES = [
  { key: 'opened', label: 'Open' },
  { key: 'merged', label: 'Merged' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
] as const;

export type MrState = (typeof MR_STATES)[number]['key'];

export type Tone = 'good' | 'bad' | 'warn' | 'muted';
export type Badge = { text: string; tone: Tone };

const MERGEABILITY_TONES: Record<string, Tone> = { ok: 'good', wait: 'warn', blocked: 'bad' };

/** The marks on a merge request's row: draft, conflicts, what blocks the merge, approvals. */
export function mrBadges(row: MergeRequestRow): Badge[] {
  const badges: Badge[] = [];
  if (row.state !== 'opened') return badges;
  if (row.draft) badges.push({ text: 'Draft', tone: 'muted' });
  if (row.hasConflicts) badges.push({ text: 'Conflicts', tone: 'bad' });
  else if (row.mergeability.text && row.mergeability.tone !== 'none') badges.push({ text: row.mergeability.text, tone: MERGEABILITY_TONES[row.mergeability.tone] ?? 'muted' });
  if (row.approval) badges.push(row.approval.approved ? { text: 'Approved', tone: 'good' } : { text: `${row.approval.left} approval${row.approval.left === 1 ? '' : 's'} left`, tone: 'warn' });
  return badges;
}

/** What a list says of how many there are: "12 open", or "30+ open" when GitLab gave no total. */
export function mrCountText(counts: { opened: number | null; merged: number | null; closed: number | null; all: number | null } | undefined, state: MrState): string {
  const total = counts ? counts[state === 'opened' ? 'opened' : state] : null;
  const word = MR_STATES.find((item) => item.key === state)?.label.toLowerCase() ?? '';
  return total === null || total === undefined ? '' : `${total} ${word}`.trim();
}

type MrParts = Exclude<MergeRequestAnswer, GitlabFailure>;

/** One part of a merge request's page out of its answer, or null while it is not there (or failed). */
export function mrPart<P extends MrParts['part']>(answer: MergeRequestAnswer | undefined, part: P): Extract<MrParts, { part: P }> | null {
  return answer && 'part' in answer && answer.part === part ? (answer as Extract<MrParts, { part: P }>) : null;
}

export type MrAction = 'merge' | 'merge-auto' | 'close' | 'reopen' | 'approve' | 'unapprove' | 'ready' | 'draft' | 'rebase';

export const MR_ACTION_COPY: Record<MrAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  merge: { title: 'Merge', text: 'It is merged into the target branch now.', confirm: 'Merge' },
  'merge-auto': { title: 'Merge when the pipeline succeeds', text: 'GitLab merges it as soon as its pipeline passes.', confirm: 'Merge when it passes' },
  close: { title: 'Close merge request', text: 'It is closed without merging. It can be reopened.', confirm: 'Close', destructive: true },
  reopen: { title: 'Reopen merge request', text: 'It is open again.', confirm: 'Reopen' },
  approve: { title: 'Approve', text: 'Your approval counts for the commit you read.', confirm: 'Approve' },
  unapprove: { title: 'Take back the approval', text: 'Your approval is removed.', confirm: 'Take back', destructive: true },
  ready: { title: 'Mark as ready', text: 'The draft mark is removed from the title.', confirm: 'Mark as ready' },
  draft: { title: 'Mark as a draft', text: 'It cannot be merged until it is marked ready.', confirm: 'Mark as a draft' },
  rebase: { title: 'Rebase', text: 'GitLab rebases the source branch onto the target.', confirm: 'Rebase' },
};

/** Whether a merge request can be merged from the phone, and if not why; `auto` when GitLab can wait for its pipeline. */
export function mergeAdvice(head: MergeRequestHead): { allowed: boolean; reason: string | null; auto: boolean } {
  const no = (reason: string) => ({ allowed: false, reason, auto: false });
  if (head.state !== 'opened') return no(`It is ${head.state}.`);
  if (head.draft) return no('It is a draft: mark it ready first.');
  if (!head.canMerge) return no('Your GitLab account cannot merge here.');
  if (head.hasConflicts) return no('It has conflicts: rebase it or resolve them first.');
  if (head.rebaseInProgress) return no('A rebase is running.');
  return { allowed: true, reason: head.mergeability.tone === 'blocked' ? head.mergeability.text : null, auto: head.mergeability.code === 'ci_still_running' && !head.mergeWhenPipelineSucceeds };
}

/** The parameters of edit-gitlab-merge-request for an action on a merge request. */
export function mrEditParams(action: MrAction, head: MergeRequestHead): Record<string, unknown> {
  const iid = head.iid;
  if (action === 'merge' || action === 'merge-auto') {
    return {
      kind: 'merge',
      iid,
      ...(head.sha ? { sha: head.sha } : {}),
      ...(head.squash ? { squash: true } : {}),
      ...(head.removeSourceBranch ? { removeSourceBranch: true } : {}),
      ...(action === 'merge-auto' ? { whenPipelineSucceeds: true } : {}),
    };
  }
  if (action === 'approve') return { kind: 'approve', iid, ...(head.sha ? { sha: head.sha } : {}) };
  if (action === 'ready' || action === 'draft') return { kind: 'draft', iid, title: head.title, draft: action === 'draft' };
  return { kind: action, iid };
}

/** The actions the "…" of an open merge request offers, from what the account may do. */
export function mrActions(head: MergeRequestHead, approvals: MrApprovals | null): MrAction[] {
  if (head.state === 'closed') return ['reopen'];
  if (head.state !== 'opened') return [];
  const list: MrAction[] = [];
  if (approvals?.userCanApprove && !approvals.userHasApproved) list.push('approve');
  if (approvals?.userHasApproved) list.push('unapprove');
  list.push(head.draft ? 'ready' : 'draft');
  if (head.divergedCommits > 0) list.push('rebase');
  list.push('close');
  return list;
}

/** Who approved a merge request, or how many approvals it needs. Null when nobody approved it and it needs none: GitLab calls that approved too. */
export function approvalText({ approved, left, approvedBy }: MrApprovals): string | null {
  if (approved && !approvedBy.length) return null;
  const state = approved ? 'Approved' : `${left} approval${left === 1 ? '' : 's'} needed`;
  return [state, approvedBy.map((person) => person.username).join(', ')].filter(Boolean).join(' · ');
}

/** How many of a merge request's threads are still to resolve. */
export function openThreads(items: readonly MrTimelineItem[]): number {
  return items.filter((item) => item.kind === 'thread' && item.resolvable && !item.resolved).length;
}

/** The words of a system note: who did it and what. */
export function eventLine(item: Extract<MrTimelineItem, { kind: 'event' }>): string {
  // A note can go on for lines (the commits an update added, a link to compare them): the first line says it.
  const first = item.body.split('\n').find((line) => line.trim() !== '') ?? '';
  return `${item.actor.name || item.actor.username} ${first.trim()}`.trim();
}

/** Where a thread sits in the diff: `path:line`, or none. */
export function positionText(position: { path: string; oldLine: number | null; newLine: number | null } | null): string {
  if (!position) return '';
  const line = position.newLine ?? position.oldLine;
  return line === null ? position.path : `${position.path}:${line}`;
}

export type FileStatus = 'added' | 'deleted' | 'renamed' | 'modified';

export const FILE_MARKS: Record<FileStatus, string> = { added: 'A', deleted: 'D', renamed: 'R', modified: 'M' };

// --- Issues ---

export type IssueAction = 'close' | 'reopen';

export const ISSUE_ACTION_COPY: Record<IssueAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  close: { title: 'Close issue', text: 'It is closed. It can be reopened.', confirm: 'Close', destructive: true },
  reopen: { title: 'Reopen issue', text: 'It is open again.', confirm: 'Reopen' },
};

/** The one action an issue's button offers, when the account may do it. */
export function issueAction(head: IssueHead): IssueAction | null {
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
export function issueEventLine(event: IssueEvent): string {
  const what = event.message || EVENT_VERBS[event.type] || event.type.replace(/[-_]/g, ' ');
  const renamed = event.type === 'renamed' && event.from && event.to ? ` from ${event.from} to ${event.to}` : '';
  return `${event.actor} ${what}${renamed}${event.subject ? ` ${event.subject}` : ''}`.trim();
}

/** A row of the issues as the app draws it (issues/model.ts). */
export function gitlabLine(row: IssueRow): IssueLine {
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

export function gitlabPage(head: IssueHead): IssuePage {
  return {
    number: head.number,
    title: head.title,
    url: head.url,
    open: head.state === 'OPEN',
    confidential: head.confidential,
    byline: `${head.reference || `#${head.number}`} · ${head.message.author}`,
    marks: marksOf(head.locked && 'locked'),
    createdAt: head.createdAt,
    labels: head.labels,
    facts: factsOf(head.assignees, head.milestone?.title, head.dueDate),
    body: head.message.body,
  };
}

/** An entry of an issue's notes: GitLab's system notes are its events. */
export function gitlabEntry(item: IssueMessage | IssueEvent, at: number): IssueEntry {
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

export type Bucket = 'success' | 'failed' | 'running' | 'pending' | 'canceled' | 'skipped' | 'manual';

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

export function bucketOf(status: string): Bucket {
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

export function statusWords(status: string): string {
  return WORDS[status] ?? (status ? status.replace(/_/g, ' ') : 'Unknown');
}

/** Whether a pipeline or a job is still going: read again until it is not. */
export function isActive(status: string): boolean {
  return ['created', 'waiting_for_resource', 'preparing', 'pending', 'running', 'canceling', 'scheduled'].includes(status);
}

/** When to read a pipeline, a job or a log again: every 5 s while it goes (a failed read too), never when it is over. */
export function pollDelay(active: boolean, failed = false): number | false {
  return active || failed ? 5_000 : false;
}

/** "2h 3m", "4m 5s", "9s": seconds as GitLab's pages show them; empty when GitLab gave none. */
export function durationText(seconds: number | null | undefined): string {
  if (seconds === null || seconds === undefined || !Number.isFinite(seconds) || seconds < 0) return '';
  const whole = Math.round(seconds);
  const hours = Math.floor(whole / 3600);
  const minutes = Math.floor((whole % 3600) / 60);
  const rest = whole % 60;
  if (hours) return `${hours}h ${minutes}m`;
  return minutes ? `${minutes}m ${rest}s` : `${rest}s`;
}

/** A pipeline's title: its name, else `#id` with the ref. */
export function pipelineTitle(pipeline: Pick<PipelineRow, 'id' | 'name' | 'ref' | 'mrIid'>): string {
  const name = pipeline.name || (pipeline.mrIid ? `Merge request !${pipeline.mrIid}` : pipeline.ref);
  return `#${pipeline.id} ${name}`.trim();
}

export type PipelineAction = 'retry' | 'cancel';

export const PIPELINE_ACTION_COPY: Record<PipelineAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  retry: { title: 'Retry failed jobs', text: 'The jobs of the pipeline that failed run again.', confirm: 'Retry' },
  cancel: { title: 'Cancel pipeline', text: 'Its running and waiting jobs are cancelled.', confirm: 'Cancel pipeline', destructive: true },
};

/** What a pipeline's buttons offer: Cancel while it goes, Retry when something failed or was cancelled. */
export function pipelineActions(pipeline: Pick<PipelineRow, 'status'>): PipelineAction[] {
  if (isActive(pipeline.status)) return ['cancel'];
  return ['failed', 'canceled'].includes(pipeline.status) ? ['retry'] : [];
}

export type JobAction = 'retry-job' | 'cancel-job' | 'play-job';

export const JOB_ACTION_COPY: Record<JobAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
  'retry-job': { title: 'Run the job again', text: 'A new job is made from this one.', confirm: 'Run again' },
  'cancel-job': { title: 'Cancel job', text: 'The job is cancelled.', confirm: 'Cancel job', destructive: true },
  'play-job': { title: 'Run the job', text: 'The manual job starts now.', confirm: 'Run' },
};

/** What a job's buttons offer. */
export function jobActions(job: Pick<JobRow, 'status'>): JobAction[] {
  if (job.status === 'manual') return ['play-job'];
  if (isActive(job.status)) return ['cancel-job'];
  return ['success', 'failed', 'canceled'].includes(job.status) ? ['retry-job'] : [];
}

export type LogKind = 'plain' | 'command' | 'section' | 'error';
export type LogLine = { text: string; kind: LogKind };

const ESC = String.fromCharCode(27);
const ANSI = new RegExp(`${ESC}\\[[0-9;?]*[A-Za-z]`, 'g');
const SECTION_START = /^section_start:\d+:/;
const SECTION_END = /^section_end:\d+:/;
const FAILURE = /^(?:ERROR:|FATAL:|fatal:|Job failed)/;

const lastText = (parts: readonly string[]): string =>
  parts
    .filter((part) => part.trim() !== '')
    .pop()
    ?.trimEnd() ?? '';

/**
 * A job's log as lines: GitLab's colour codes taken out, a line redrawn with a carriage return (a progress bar) kept
 * as its last state, and the markers of sections (`section_start:…`, `section_end:…`) reduced to the title of the
 * section, a line of its own; the end markers go.
 */
export function logLines(raw: string): LogLine[] {
  const lines: LogLine[] = [];
  for (const line of raw.split('\n')) {
    const parts = line.split('\r').map((part) => part.replace(ANSI, ''));
    if (SECTION_END.test(parts[0] ?? '')) continue;
    if (SECTION_START.test(parts[0] ?? '')) {
      const title = lastText(parts.slice(1));
      if (title) lines.push({ text: title, kind: 'section' });
      continue;
    }
    const text = lastText(parts);
    lines.push({ text, kind: text.startsWith('$ ') ? 'command' : FAILURE.test(text) ? 'error' : 'plain' });
  }
  return lines;
}

const GOING = ['preparing', 'running', 'canceling'];

/** A pipeline's job counts for its summary line: "12 jobs, 2 failed, 1 running, 3 waiting". */
export function jobCounts(stages: readonly { jobs: readonly Pick<JobRow, 'status' | 'allowFailure'>[] }[]): string {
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
