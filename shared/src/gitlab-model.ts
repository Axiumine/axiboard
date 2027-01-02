// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's merge requests, as the desktop's views but smaller, on the phone and on the terminal: what may be done with
// one and what is said before. Pure: no screen, no call.
import type { GitlabFailure, MergeRequestAnswer, MergeRequestHead, MergeRequestRow, MrApprovals, MrTimelineItem, StatusAnswer } from './remote/dto-gitlab';
import type { RepoRef, Notice } from './issues-model';

type GitlabRef = RepoRef;

const GITLAB_VIEWS = ['mrs', 'issues', 'pipelines'] as const;
type GitlabView = (typeof GITLAB_VIEWS)[number];

/** The view a saved value names, else the first. */
function parseGitlabView(value: unknown): GitlabView {
  return GITLAB_VIEWS.find((view) => view === value) ?? 'mrs';
}

// --- What the tab can show of a folder ---

/** Whether a folder is on GitLab (signed in or not), for a computer that does not tell the services itself. Not while unknown, or without glab. */
function gitlabOffered(status: StatusAnswer | undefined): boolean {
  return !!status && 'state' in status && (status.state === 'ready' || status.state === 'signed-out');
}

/** What to say instead of the lists when the folder has no GitLab to show; null when it has. */
function statusProblem(status: StatusAnswer | undefined): { title: string; text: string } | null {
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

function errorTitle(code: string | undefined): string {
  return (code && ERROR_TITLES[code]) || 'GitLab did not answer';
}

/** The words for a failed answer: its error, else `fallback`. */
function failureText(answer: GitlabFailure | undefined, fallback: string): string {
  return answer?.error || fallback;
}

/** A GitLab page address the phone may open (https only), else null. */
function webAddress(url: string | null | undefined): string | null {
  return typeof url === 'string' && /^https:\/\//i.test(url) ? url : null;
}

/** A label's colour as a style value: GitLab's six hex digits, else none. */
function labelColor(color: string): string | null {
  return /^[0-9a-f]{6}$/i.test(color) ? `#${color}` : null;
}

// --- What happened: the line over the list ---

/** The notice for an answer to a change: what GitLab said, or `done`; for a failure, its error, or `failed`. */
function noticeOf(answer: { ok?: boolean; error?: string; message?: string }, done: string, failed: string): Notice {
  return answer.ok ? { kind: 'ok', text: answer.message || done } : { kind: 'error', text: answer.error || failed };
}

// --- Merge requests ---

type MrKind = 'open' | 'draft' | 'merged' | 'closed';

function mrKind(row: Pick<MergeRequestRow, 'state' | 'draft'>): MrKind {
  if (row.state === 'merged') return 'merged';
  if (row.state === 'closed' || row.state === 'locked') return 'closed';
  return row.draft ? 'draft' : 'open';
}

const MR_STATES = [
  { key: 'opened', label: 'Open' },
  { key: 'merged', label: 'Merged' },
  { key: 'closed', label: 'Closed' },
  { key: 'all', label: 'All' },
] as const;

type MrState = (typeof MR_STATES)[number]['key'];

type Tone = 'good' | 'bad' | 'warn' | 'muted';
type Badge = { text: string; tone: Tone };

const MERGEABILITY_TONES: Record<string, Tone> = { ok: 'good', wait: 'warn', blocked: 'bad' };

function approvalBadge({ approved, left }: { approved: boolean; left: number }): Badge {
  if (approved) return { text: 'Approved', tone: 'good' };
  const plural = left === 1 ? '' : 's';
  return { text: `${left} approval${plural} left`, tone: 'warn' };
}

/** The marks on a merge request's row: draft, conflicts, what blocks the merge, approvals. */
function mrBadges(row: MergeRequestRow): Badge[] {
  const badges: Badge[] = [];
  if (row.state !== 'opened') return badges;
  if (row.draft) badges.push({ text: 'Draft', tone: 'muted' });
  if (row.hasConflicts) badges.push({ text: 'Conflicts', tone: 'bad' });
  else if (row.mergeability.text && row.mergeability.tone !== 'none') badges.push({ text: row.mergeability.text, tone: MERGEABILITY_TONES[row.mergeability.tone] ?? 'muted' });
  if (row.approval) badges.push(approvalBadge(row.approval));
  return badges;
}

/** What a list says of how many there are: "12 open", or "30+ open" when GitLab gave no total. */
function mrCountText(counts: { opened: number | null; merged: number | null; closed: number | null; all: number | null } | undefined, state: MrState): string {
  const total = counts ? counts[state] : null;
  const word = MR_STATES.filter((item) => item.key === state)
    .map((item) => item.label.toLowerCase())
    .join('');
  return total === null ? '' : `${total} ${word}`.trim();
}

type MrParts = Exclude<MergeRequestAnswer, GitlabFailure>;

function isPart<P extends MrParts['part']>(answer: MergeRequestAnswer | undefined, part: P): answer is Extract<MrParts, { part: P }> {
  return !!answer && 'part' in answer && answer.part === part;
}

/** One part of a merge request's page out of its answer, or null while it is not there (or failed). */
function mrPart<P extends MrParts['part']>(answer: MergeRequestAnswer | undefined, part: P): Extract<MrParts, { part: P }> | null {
  return isPart(answer, part) ? answer : null;
}

type MrAction = 'merge' | 'merge-auto' | 'close' | 'reopen' | 'approve' | 'unapprove' | 'ready' | 'draft' | 'rebase';

const MR_ACTION_COPY: Record<MrAction, { title: string; text: string; confirm: string; destructive?: boolean }> = {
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
function mergeAdvice(head: MergeRequestHead): { allowed: boolean; reason: string | null; auto: boolean } {
  const no = (reason: string) => ({ allowed: false, reason, auto: false });
  if (head.state !== 'opened') return no(`It is ${head.state}.`);
  if (head.draft) return no('It is a draft: mark it ready first.');
  if (!head.canMerge) return no('Your GitLab account cannot merge here.');
  if (head.hasConflicts) return no('It has conflicts: rebase it or resolve them first.');
  if (head.rebaseInProgress) return no('A rebase is running.');
  return { allowed: true, reason: head.mergeability.tone === 'blocked' ? head.mergeability.text : null, auto: head.mergeability.code === 'ci_still_running' && !head.mergeWhenPipelineSucceeds };
}

/** How a merge is made: squashing its commits, taking its source branch away. */
type MergeOptions = { squash: boolean; removeSourceBranch: boolean };

function mergeParams(action: MrAction, head: MergeRequestHead, options: MergeOptions | undefined): Record<string, unknown> {
  // What was chosen is said whole: a choice taken away must not fall back on what the merge request asks for.
  if (options) return { kind: 'merge', iid: head.iid, ...(head.sha ? { sha: head.sha } : {}), ...options, whenPipelineSucceeds: action === 'merge-auto' };
  return {
    kind: 'merge',
    iid: head.iid,
    ...(head.sha ? { sha: head.sha } : {}),
    ...(head.squash ? { squash: true } : {}),
    ...(head.removeSourceBranch ? { removeSourceBranch: true } : {}),
    ...(action === 'merge-auto' ? { whenPipelineSucceeds: true } : {}),
  };
}

/** The parameters of edit-gitlab-merge-request for an action on a merge request; `options` are a merge's. */
function mrEditParams(action: MrAction, head: MergeRequestHead, options?: MergeOptions): Record<string, unknown> {
  const iid = head.iid;
  if (action === 'merge' || action === 'merge-auto') return mergeParams(action, head, options);
  if (action === 'approve') return { kind: 'approve', iid, ...(head.sha ? { sha: head.sha } : {}) };
  if (action === 'ready' || action === 'draft') return { kind: 'draft', iid, title: head.title, draft: action === 'draft' };
  return { kind: action, iid };
}

/** The actions the "…" of an open merge request offers, from what the account may do. */
function mrActions(head: MergeRequestHead, approvals: MrApprovals | null): MrAction[] {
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
function approvalText({ approved, left, approvedBy }: MrApprovals): string | null {
  if (approved && !approvedBy.length) return null;
  const plural = left === 1 ? '' : 's';
  const state = approved ? 'Approved' : `${left} approval${plural} needed`;
  return [state, approvedBy.map((person) => person.username).join(', ')].filter(Boolean).join(' · ');
}

/** How many of a merge request's threads are still to resolve. */
function openThreads(items: readonly MrTimelineItem[]): number {
  return items.filter((item) => item.kind === 'thread' && item.resolvable && !item.resolved).length;
}

/** The words of a system note: who did it and what. */
function eventLine(item: Extract<MrTimelineItem, { kind: 'event' }>): string {
  // A note can go on for lines (the commits an update added, a link to compare them): the first line says it.
  const first = item.body.split('\n').find((line) => line.trim() !== '') ?? '';
  return `${item.actor.name || item.actor.username} ${first.trim()}`.trim();
}

/** Where a thread sits in the diff: `path:line`, or none. */
function positionText(position: { path: string; oldLine: number | null; newLine: number | null } | null): string {
  if (!position) return '';
  const line = position.newLine ?? position.oldLine;
  return line === null ? position.path : `${position.path}:${line}`;
}

type FileStatus = 'added' | 'deleted' | 'renamed' | 'modified';

const FILE_MARKS: Record<FileStatus, string> = { added: 'A', deleted: 'D', renamed: 'R', modified: 'M' };

// --- Where a merge request stands ---

type StatusKind = 'ok' | 'wait' | 'fail';
type StatusRow = { kind: StatusKind; text: string };

type PipelineKind = StatusKind | 'none';

const PIPELINES = new Map<string, [kind: PipelineKind, words: string]>([
  ['success', ['ok', 'passed']],
  ['failed', ['fail', 'failed']],
  ['running', ['wait', 'running']],
  ['pending', ['wait', 'pending']],
  ['created', ['wait', 'pending']],
  ['preparing', ['wait', 'pending']],
  ['waiting_for_resource', ['wait', 'pending']],
  ['scheduled', ['wait', 'scheduled']],
  ['canceled', ['none', 'canceled']],
  ['canceling', ['none', 'canceling']],
  ['skipped', ['none', 'skipped']],
  ['manual', ['wait', 'waiting for a manual job']],
]);

/** What a merge request's pipeline is: its kind (for the mark or the colour) and its words. */
function mrPipelineWords(status: string): { kind: PipelineKind; words: string } {
  const known = PIPELINES.get(status);
  return known ? { kind: known[0], words: known[1] } : { kind: 'none', words: status.replace(/_/g, ' ') };
}

/** What is read of a merge request's head to say where it stands. */
type StandingHead = Pick<MergeRequestHead, 'state' | 'blockingDiscussionsResolved' | 'divergedCommits' | 'rebaseInProgress' | 'mergeError'> & {
  mergeability: Pick<MergeRequestHead['mergeability'], 'tone' | 'text'>;
  pipeline: { status: string } | null;
};
type StandingApprovals = { approved: boolean; required: number; left: number; approvedBy: readonly { username: string }[] };

const MERGE_KINDS: Record<string, StatusKind> = { ok: 'ok', blocked: 'fail', wait: 'wait', none: 'wait' };
const counted = (count: number, noun: string): string => `${count} ${noun}${count === 1 ? '' : 's'}`;

function approvalRows(approvals: StandingApprovals | null): StatusRow[] {
  const rows: StatusRow[] = [];
  if (approvals?.approvedBy.length) rows.push({ kind: 'ok', text: `Approved by ${approvals.approvedBy.map((person) => person.username).join(', ')}` });
  if (approvals && !approvals.approved && approvals.left > 0) rows.push({ kind: 'wait', text: `${counted(approvals.left, 'approval')} left of ${approvals.required}` });
  return rows;
}

/** What is known of the branch of an open merge request: its threads, its distance from the target, a rebase, an error. */
function branchRows(head: StandingHead): StatusRow[] {
  const rows: StatusRow[] = [];
  if (head.state === 'opened' && !head.blockingDiscussionsResolved) rows.push({ kind: 'wait', text: 'Some threads are not resolved' });
  if (head.state === 'opened' && head.divergedCommits > 0) rows.push({ kind: 'wait', text: `The target branch is ${counted(head.divergedCommits, 'commit')} ahead` });
  if (head.rebaseInProgress) rows.push({ kind: 'wait', text: 'The branch is being rebased' });
  if (head.mergeError) rows.push({ kind: 'fail', text: head.mergeError });
  return rows;
}

/** The lines of what is known: the merge status, the pipeline, the approvals, the threads, the branch. */
function mrStatusRows(head: StandingHead, approvals: StandingApprovals | null): StatusRow[] {
  const { mergeability, pipeline } = head;
  const rows: StatusRow[] = [];
  if (head.state === 'opened' && mergeability.text) rows.push({ kind: MERGE_KINDS[mergeability.tone] ?? 'wait', text: mergeability.text });
  if (pipeline) {
    const { kind, words } = mrPipelineWords(pipeline.status);
    rows.push({ kind: kind === 'none' ? 'wait' : kind, text: `Pipeline ${words}` });
  }
  return [...rows, ...approvalRows(approvals), ...branchRows(head)];
}

/** After a merge: who merged it; after a close: who closed it. */
function mrEndLine({ state, mergedBy, closedBy }: { state: string; mergedBy: { username: string } | null; closedBy: { username: string } | null }): string {
  const merged = state === 'merged';
  const who = merged ? mergedBy : closedBy;
  return `${merged ? 'Merged' : 'Closed'}${who ? ' by ' + who.username : ''}.`;
}

// --- A new merge request ---

/** A first title for a merge request from the name of its branch: `feat/add-widgets` is "Add widgets". */
function titleFromBranch(branch: string): string {
  const last = branch.slice(branch.lastIndexOf('/') + 1);
  const words = last.replace(/[-_]+/g, ' ').trim();
  return words ? words.charAt(0).toUpperCase() + words.slice(1) : '';
}

/** What is wrong with a draft, in words, or null. */
function newMrRefusal(draft: { source: string; target: string; title: string }): string | null {
  if (!draft.source) return 'Choose the branch the merge request comes from.';
  if (!draft.target) return 'Choose the branch it goes into.';
  if (draft.source === draft.target) return 'The source and the target branch must differ.';
  return draft.title.trim() ? null : 'Give the merge request a title.';
}

export {
  type GitlabRef,
  type MergeOptions,
  type GitlabView,
  parseGitlabView,
  gitlabOffered,
  statusProblem,
  errorTitle,
  failureText,
  webAddress,
  labelColor,
  noticeOf,
  type MrKind,
  mrKind,
  MR_STATES,
  type MrState,
  type Tone,
  type Badge,
  mrBadges,
  mrCountText,
  mrPart,
  type MrAction,
  MR_ACTION_COPY,
  mergeAdvice,
  mrEditParams,
  mrActions,
  approvalText,
  openThreads,
  eventLine,
  positionText,
  type FileStatus,
  FILE_MARKS,
  type PipelineKind,
  mrPipelineWords,
  mrStatusRows,
  mrEndLine,
  titleFromBranch,
  newMrRefusal,
};
