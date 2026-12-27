// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, it } from '@jest/globals';

import {
  bucketOf,
  durationText,
  errorTitle,
  eventLine,
  failureText,
  gitlabOffered,
  gitlabEntry,
  gitlabLine,
  gitlabPage,
  isActive,
  ISSUE_ACTION_COPY,
  issueAction,
  issueEventLine,
  jobActions,
  jobCounts,
  labelColor,
  logLines,
  MR_ACTION_COPY,
  mergeAdvice,
  mrActions,
  mrBadges,
  mrCountText,
  mrEditParams,
  mrKind,
  mrPart,
  noticeOf,
  openThreads,
  parseGitlabView,
  pipelineActions,
  pipelineTitle,
  pollDelay,
  positionText,
  statusProblem,
  statusWords,
  webAddress,
  type IssueHead,
  type MergeRequestAnswer,
  type MergeRequestHead,
  type MergeRequestRow,
  type MrApprovals,
  type StatusAnswer,
} from '../model';

const person = { id: 1, username: 'ann', name: 'Ann', avatar: null };

const row = (extra: Partial<MergeRequestRow> = {}): MergeRequestRow => ({
  iid: 12,
  id: 90,
  title: 'Fix login',
  url: 'https://gitlab.com/acme/widgets/-/merge_requests/12',
  state: 'opened',
  draft: false,
  ref: 'acme/widgets!12',
  author: person,
  createdAt: null,
  updatedAt: null,
  mergedAt: null,
  closedAt: null,
  labels: [],
  assignees: [],
  reviewers: [],
  milestone: null,
  sourceBranch: 'fix',
  targetBranch: 'main',
  comments: 0,
  upvotes: 0,
  hasConflicts: false,
  mergeability: { code: 'mergeable', text: 'Ready to merge', tone: 'ok' },
  pipeline: null,
  approval: null,
  sha: 'a'.repeat(40),
  ...extra,
});

const head = (extra: Partial<MergeRequestHead> = {}): MergeRequestHead => ({
  ...row(),
  description: '',
  mergeWhenPipelineSucceeds: false,
  squash: false,
  removeSourceBranch: false,
  changesCount: 3,
  divergedCommits: 0,
  rebaseInProgress: false,
  mergeError: null,
  blockingDiscussionsResolved: true,
  locked: false,
  mergedBy: null,
  closedBy: null,
  canMerge: true,
  subscribed: false,
  sourceProjectId: 1,
  targetProjectId: 1,
  ...extra,
});

const target = { host: 'gitlab.com', path: 'acme/widgets', remote: 'origin', remotes: [] };

describe('what the tab can show of a folder', () => {
  it('offers GitLab for a project on it, signed in or not, and not before it is known', () => {
    expect(gitlabOffered(undefined)).toBe(false);
    expect(gitlabOffered({ state: 'ready', target, hosts: [] })).toBe(true);
    expect(gitlabOffered({ state: 'signed-out', target, hosts: [], error: 'Sign in' })).toBe(true);
    expect(gitlabOffered({ state: 'glab-missing', error: 'no glab' })).toBe(false);
    expect(gitlabOffered({ state: 'no-project', error: 'x', otherHosts: [], hosts: [] })).toBe(false);
    expect(gitlabOffered({ error: 'x' })).toBe(false);
  });

  it('says what is missing in place of the lists', () => {
    const cases: [StatusAnswer | undefined, string | null][] = [
      [undefined, null],
      [{ state: 'ready', target, hosts: [] }, null],
      [{ state: 'glab-missing', error: 'Install glab' }, 'GitLab CLI missing'],
      [{ state: 'no-project', error: 'x', otherHosts: [], hosts: [] }, 'No GitLab remote'],
      [{ state: 'signed-out', target, hosts: [], error: 'Sign in to gitlab.com' }, 'Not signed in'],
      [{ state: 'failed', error: 'git broke', code: 'git-failed' }, 'GitLab did not answer'],
      [{ error: 'Slow down', code: 'rate-limited' }, 'GitLab is limiting requests'],
      [{}, 'GitLab did not answer'],
    ];
    for (const [status, title] of cases) expect(statusProblem(status)?.title ?? null).toBe(title);
    expect(statusProblem({ state: 'signed-out', target, hosts: [], error: 'Sign in to gitlab.com' })?.text).toBe('Sign in to gitlab.com');
    expect(statusProblem({})?.text).toBe('GitLab could not be read.');
  });

  it('words errors and addresses', () => {
    expect(errorTitle('forbidden')).toBe('Not allowed');
    expect(errorTitle('nope')).toBe('GitLab did not answer');
    expect(errorTitle(undefined)).toBe('GitLab did not answer');
    expect(failureText({ error: 'Boom' }, 'x')).toBe('Boom');
    expect(failureText(undefined, 'fallback')).toBe('fallback');
    expect(webAddress('https://gitlab.com/x')).toBe('https://gitlab.com/x');
    expect(webAddress('http://gitlab.com/x')).toBeNull();
    expect(webAddress(null)).toBeNull();
    expect(labelColor('ff8800')).toBe('#ff8800');
    expect(labelColor('red')).toBeNull();
    expect(parseGitlabView('issues')).toBe('issues');
    expect(parseGitlabView('x')).toBe('mrs');
    expect(noticeOf({ ok: true, message: 'Merged.' }, 'Done.', 'x')).toEqual({ kind: 'ok', text: 'Merged.' });
    expect(noticeOf({ ok: true }, 'Done.', 'x')).toEqual({ kind: 'ok', text: 'Done.' });
    expect(noticeOf({ error: 'No' }, 'Done.', 'x')).toEqual({ kind: 'error', text: 'No' });
    expect(noticeOf({}, 'Done.', 'It failed')).toEqual({ kind: 'error', text: 'It failed' });
  });
});

describe('merge requests', () => {
  it("tells a merge request's kind", () => {
    expect(mrKind(row())).toBe('open');
    expect(mrKind(row({ draft: true }))).toBe('draft');
    expect(mrKind(row({ state: 'merged' }))).toBe('merged');
    expect(mrKind(row({ state: 'closed' }))).toBe('closed');
    expect(mrKind(row({ state: 'locked' }))).toBe('closed');
  });

  it('marks a row with what blocks it', () => {
    expect(mrBadges(row())).toEqual([{ text: 'Ready to merge', tone: 'good' }]);
    expect(mrBadges(row({ state: 'merged' }))).toEqual([]);
    expect(mrBadges(row({ draft: true, hasConflicts: true, approval: { approved: false, left: 1 } }))).toEqual([
      { text: 'Draft', tone: 'muted' },
      { text: 'Conflicts', tone: 'bad' },
      { text: '1 approval left', tone: 'warn' },
    ]);
    expect(mrBadges(row({ mergeability: { code: 'ci_still_running', text: 'The pipeline is still running', tone: 'wait' }, approval: { approved: true, left: 0 } }))).toEqual([
      { text: 'The pipeline is still running', tone: 'warn' },
      { text: 'Approved', tone: 'good' },
    ]);
    expect(mrBadges(row({ approval: { approved: false, left: 2 }, mergeability: { code: '', text: '', tone: 'none' } }))).toEqual([{ text: '2 approvals left', tone: 'warn' }]);
    expect(mrBadges(row({ mergeability: { code: 'x', text: 'Odd', tone: 'blocked' } }))).toEqual([{ text: 'Odd', tone: 'bad' }]);
  });

  it('counts the merge requests of a state', () => {
    const counts = { opened: 3, merged: 40, closed: null, all: null };
    expect(mrCountText(counts, 'opened')).toBe('3 open');
    expect(mrCountText(counts, 'merged')).toBe('40 merged');
    expect(mrCountText(counts, 'closed')).toBe('');
    expect(mrCountText(undefined, 'opened')).toBe('');
  });

  it('says whether a merge request can be merged here, and why not', () => {
    expect(mergeAdvice(head())).toEqual({ allowed: true, reason: null, auto: false });
    expect(mergeAdvice(head({ state: 'merged' }))).toEqual({ allowed: false, reason: 'It is merged.', auto: false });
    expect(mergeAdvice(head({ draft: true })).reason).toMatch(/draft/);
    expect(mergeAdvice(head({ canMerge: false })).reason).toMatch(/cannot merge/);
    expect(mergeAdvice(head({ hasConflicts: true })).reason).toMatch(/conflicts/);
    expect(mergeAdvice(head({ rebaseInProgress: true })).reason).toMatch(/rebase/);
    const running = head({ mergeability: { code: 'ci_still_running', text: 'The pipeline is still running', tone: 'wait' } });
    expect(mergeAdvice(running)).toEqual({ allowed: true, reason: null, auto: true });
    expect(mergeAdvice({ ...running, mergeWhenPipelineSucceeds: true }).auto).toBe(false);
    expect(mergeAdvice(head({ mergeability: { code: 'need_rebase', text: 'It needs a rebase', tone: 'blocked' } }))).toEqual({ allowed: true, reason: 'It needs a rebase', auto: false });
  });

  it('builds what edit-gitlab-merge-request takes', () => {
    expect(mrEditParams('merge', head())).toEqual({ kind: 'merge', iid: 12, sha: 'a'.repeat(40) });
    expect(mrEditParams('merge-auto', head({ squash: true, removeSourceBranch: true, sha: '' }))).toEqual({
      kind: 'merge',
      iid: 12,
      squash: true,
      removeSourceBranch: true,
      whenPipelineSucceeds: true,
    });
    expect(mrEditParams('approve', head())).toEqual({ kind: 'approve', iid: 12, sha: 'a'.repeat(40) });
    expect(mrEditParams('approve', head({ sha: '' }))).toEqual({ kind: 'approve', iid: 12 });
    expect(mrEditParams('draft', head({ title: 'Fix login' }))).toEqual({ kind: 'draft', iid: 12, title: 'Fix login', draft: true });
    expect(mrEditParams('ready', head({ title: 'Draft: Fix login' }))).toEqual({ kind: 'draft', iid: 12, title: 'Draft: Fix login', draft: false });
    expect(mrEditParams('close', head())).toEqual({ kind: 'close', iid: 12 });
    expect(mrEditParams('rebase', head())).toEqual({ kind: 'rebase', iid: 12 });
    for (const action of Object.keys(MR_ACTION_COPY)) expect(MR_ACTION_COPY[action as keyof typeof MR_ACTION_COPY].confirm).toBeTruthy();
  });

  it('offers what the account may do', () => {
    const approvals = (extra: Partial<MrApprovals> = {}): MrApprovals => ({ approved: false, required: 1, left: 1, approvedBy: [], userHasApproved: false, userCanApprove: true, ...extra });
    expect(mrActions(head(), approvals())).toEqual(['approve', 'draft', 'close']);
    expect(mrActions(head({ draft: true, divergedCommits: 2 }), approvals({ userCanApprove: false }))).toEqual(['ready', 'rebase', 'close']);
    expect(mrActions(head(), approvals({ userHasApproved: true }))).toEqual(['unapprove', 'draft', 'close']);
    expect(mrActions(head(), null)).toEqual(['draft', 'close']);
    expect(mrActions(head({ state: 'closed' }), null)).toEqual(['reopen']);
    expect(mrActions(head({ state: 'merged' }), null)).toEqual([]);
  });

  it('reads a part of the answer', () => {
    const answer: MergeRequestAnswer = { ok: true, part: 'pipelines', pipelines: [] };
    expect(mrPart(answer, 'pipelines')?.pipelines).toEqual([]);
    expect(mrPart(answer, 'changes')).toBeNull();
    expect(mrPart({ error: 'x' }, 'pipelines')).toBeNull();
    expect(mrPart(undefined, 'pipelines')).toBeNull();
  });

  it('counts threads and words the timeline', () => {
    const note = { id: 1, author: person, createdAt: null, updatedAt: null, edited: false, body: 'x', mine: false, resolvable: true, resolved: false };
    const thread = (resolved: boolean, resolvable = true) => ({ kind: 'thread' as const, id: 'a1', resolvable, resolved, resolvedBy: null, resolvedAt: null, notes: [note], position: null });
    expect(openThreads([thread(false), thread(true), thread(false, false), { kind: 'note', id: 'n1', discussionId: 'd', note }])).toBe(1);
    expect(eventLine({ kind: 'event', id: 'n2', type: 'approved', actor: person, createdAt: null, body: 'approved this merge request' })).toBe('Ann approved this merge request');
    expect(eventLine({ kind: 'event', id: 'n2', type: 'x', actor: { ...person, name: '' }, createdAt: null, body: 'merged' })).toBe('ann merged');
    const commits = 'added 1 commit\n\n894177636720ff2a0b4d9101d3def154d778d27f - first c\n\n[Compare with previous version](/team/sub/widgets/-/merge_requests/3/diffs)';
    expect(eventLine({ kind: 'event', id: 'n3', type: 'commit', actor: person, createdAt: null, body: commits })).toBe('Ann added 1 commit');
    expect(eventLine({ kind: 'event', id: 'n4', type: 'x', actor: person, createdAt: null, body: '\n  \nmarked as ready\nmore' })).toBe('Ann marked as ready');
    expect(eventLine({ kind: 'event', id: 'n5', type: 'x', actor: person, createdAt: null, body: '' })).toBe('Ann');
    expect(positionText(null)).toBe('');
    expect(positionText({ path: 'a.ts', oldLine: 3, newLine: null })).toBe('a.ts:3');
    expect(positionText({ path: 'a.ts', oldLine: 3, newLine: 5 })).toBe('a.ts:5');
    expect(positionText({ path: 'a.ts', oldLine: null, newLine: null })).toBe('a.ts');
  });
});

describe('issues', () => {
  const issue = (extra: Partial<IssueHead> = {}, can: Partial<IssueHead['can']> = {}): IssueHead => ({
    number: 7,
    id: 'description',
    title: 'A bug',
    url: 'https://gitlab.com/acme/widgets/-/issues/7',
    state: 'OPEN',
    locked: false,
    confidential: false,
    createdAt: null,
    closedAt: null,
    dueDate: null,
    weight: null,
    type: 'issue',
    reference: '',
    commentCount: 0,
    labels: [],
    assignees: [],
    milestone: null,
    relatedMergeRequests: [],
    message: { kind: 'comment', id: 'description', url: '', author: 'ann', authorName: 'Ann', avatar: null, body: '', createdAt: null, editedAt: null, mine: false, internal: false, can: { update: false, delete: false, react: false }, reactions: [] },
    can: { update: true, close: true, reopen: true, react: true, write: true, delete: false, comment: true, ...can },
    ...extra,
  });

  it('offers Close for an open issue and Reopen for a closed one, when the account may', () => {
    expect(issueAction(issue())).toBe('close');
    expect(issueAction(issue({}, { close: false }))).toBeNull();
    expect(issueAction(issue({ state: 'CLOSED' }))).toBe('reopen');
    expect(issueAction(issue({ state: 'CLOSED' }, { reopen: false }))).toBeNull();
    expect(ISSUE_ACTION_COPY.close.destructive).toBe(true);
  });

  it('puts a row, the head and a note in the shape the app draws', () => {
    const person = { id: '1', login: 'bob', name: 'Bob', avatar: null };
    const milestone = { id: 'm', number: 1, title: '1.0', dueOn: null, state: 'active' };
    const row = {
      number: 7,
      title: 'A bug',
      url: '',
      state: 'CLOSED' as const,
      createdAt: '2026-12-01',
      closedAt: null,
      updatedAt: null,
      author: 'ann',
      authorAvatar: null,
      comments: 1,
      upvotes: 0,
      mergeRequests: 0,
      confidential: true,
      locked: false,
      dueDate: null,
      weight: null,
      type: 'issue',
      labels: [],
      assignees: [person],
      milestone: null,
    };
    expect(gitlabLine(row)).toMatchObject({ open: false, at: '2026-12-01', assignees: ['bob'], confidential: true });
    expect(gitlabLine({ ...row, state: 'OPEN', updatedAt: '2026-12-02' })).toMatchObject({ open: true, at: '2026-12-02' });
    expect(gitlabPage(issue())).toMatchObject({ open: true, byline: '#7 · ann', marks: '', facts: [] });
    expect(gitlabPage(issue({ reference: 'acme/widgets#7', locked: true, assignees: [person], milestone, dueDate: '2026-12-31' }))).toMatchObject({
      byline: 'acme/widgets#7 · ann',
      marks: ' · locked',
      facts: ['Assigned to bob', 'Milestone: 1.0', 'Due 2026-12-31'],
    });
    const { message } = issue();
    expect(gitlabEntry(message, 0)).toMatchObject({ kind: 'comment', key: 'mdescription', byline: 'Ann', marks: '', reactions: '' });
    expect(gitlabEntry({ ...message, authorName: '', editedAt: 'x', internal: true, reactions: [{ name: 'thumbsup', count: 2, mine: false, mineId: null, users: [] }] }, 0)).toMatchObject({
      byline: 'ann',
      marks: ' · edited · internal',
      reactions: ':thumbsup: 2',
    });
  });

  it('words an event', () => {
    const event = { kind: 'event' as const, type: 'closed', actor: 'ann', createdAt: null };
    expect(gitlabEntry(event, 3)).toMatchObject({ kind: 'event', key: 'e3', text: issueEventLine(event), at: event.createdAt });
    expect(issueEventLine(event)).toBe('ann closed this issue');
    expect(issueEventLine({ ...event, type: 'label', message: 'added the bug label', subject: 'now' })).toBe('ann added the bug label now');
    expect(issueEventLine({ ...event, type: 'moved-to' })).toBe('ann moved to');
  });

  it('words the events GitLab 19 sends for a rename, a due date and a lock', () => {
    const event = { kind: 'event' as const, type: 'renamed', actor: 'ann', createdAt: null };
    expect(issueEventLine({ ...event, from: 'Docs are stale', to: 'Docs' })).toBe('ann changed the title from Docs are stale to Docs');
    expect(issueEventLine(event)).toBe('ann changed the title');
    expect(issueEventLine({ ...event, type: 'due', subject: 'January 15, 2027' })).toBe('ann changed the due date to January 15, 2027');
    expect(issueEventLine({ ...event, type: 'locked' })).toBe('ann locked the discussion');
    expect(issueEventLine({ ...event, type: 'public' })).toBe('ann made this issue visible to everyone');
  });
});

describe('pipelines and jobs', () => {
  it('sorts statuses into the few GitLab shows', () => {
    expect(bucketOf('success')).toBe('success');
    expect(bucketOf('canceling')).toBe('running');
    expect(bucketOf('waiting_for_resource')).toBe('pending');
    expect(bucketOf('manual')).toBe('manual');
    expect(bucketOf('something-new')).toBe('pending');
    expect(statusWords('success')).toBe('Passed');
    expect(statusWords('waiting_for_resource')).toBe('Waiting for a resource');
    expect(statusWords('odd_state')).toBe('odd state');
    expect(statusWords('')).toBe('Unknown');
  });

  it('reads again while a pipeline or a job goes, and a failed read too', () => {
    for (const status of ['created', 'pending', 'running', 'canceling', 'scheduled', 'preparing', 'waiting_for_resource']) expect(isActive(status)).toBe(true);
    for (const status of ['success', 'failed', 'canceled', 'skipped', 'manual']) expect(isActive(status)).toBe(false);
    expect(pollDelay(true)).toBe(5000);
    expect(pollDelay(false)).toBe(false);
    expect(pollDelay(false, true)).toBe(5000);
  });

  it('writes durations as GitLab does', () => {
    expect(durationText(9)).toBe('9s');
    expect(durationText(125)).toBe('2m 5s');
    expect(durationText(7384)).toBe('2h 3m');
    expect(durationText(0)).toBe('0s');
    expect(durationText(null)).toBe('');
    expect(durationText(undefined)).toBe('');
    expect(durationText(-1)).toBe('');
    expect(durationText(Number.NaN)).toBe('');
  });

  it('titles a pipeline and offers what it may do', () => {
    expect(pipelineTitle({ id: 5, name: 'Nightly', ref: 'main', mrIid: null })).toBe('#5 Nightly');
    expect(pipelineTitle({ id: 5, name: null, ref: 'refs/merge-requests/12/head', mrIid: 12 })).toBe('#5 Merge request !12');
    expect(pipelineTitle({ id: 5, name: null, ref: 'main', mrIid: null })).toBe('#5 main');
    expect(pipelineActions({ status: 'running' })).toEqual(['cancel']);
    expect(pipelineActions({ status: 'failed' })).toEqual(['retry']);
    expect(pipelineActions({ status: 'canceled' })).toEqual(['retry']);
    expect(pipelineActions({ status: 'success' })).toEqual([]);
    expect(jobActions({ status: 'manual' })).toEqual(['play-job']);
    expect(jobActions({ status: 'running' })).toEqual(['cancel-job']);
    expect(jobActions({ status: 'failed' })).toEqual(['retry-job']);
    expect(jobActions({ status: 'skipped' })).toEqual([]);
  });

  it('counts the jobs', () => {
    const job = (status: string, allowFailure = false) => ({ status, allowFailure });
    expect(jobCounts([{ jobs: [job('success'), job('failed'), job('failed', true), job('running')] }, { jobs: [job('pending')] }])).toBe('5 jobs, 1 failed, 1 running, 1 waiting');
    expect(jobCounts([{ jobs: [job('success')] }])).toBe('1 job');
    expect(jobCounts([{ jobs: [job('pending'), job('created')] }])).toBe('2 jobs, 2 waiting');
  });
});

describe("a job's log", () => {
  const ESC = String.fromCharCode(27);

  it("takes out colour codes and sections' markers, and keeps the last state of a redrawn line", () => {
    const raw = [
      'Running with gitlab-runner 17.0.0',
      `section_start:1700000000:prepare\r${ESC}[0K${ESC}[36;1mPreparing the executor${ESC}[0;m`,
      'Using Docker',
      'section_end:1700000001:prepare\r' + ESC + '[0K',
      `${ESC}[32;1m$ npm ci${ESC}[0;m`,
      'Downloading 10%\rDownloading 60%\rDownloading 100%',
      '',
      `${ESC}[31;1mERROR: Job failed: exit code 1${ESC}[0;m`,
    ].join('\n');
    expect(logLines(raw)).toEqual([
      { text: 'Running with gitlab-runner 17.0.0', kind: 'plain' },
      { text: 'Preparing the executor', kind: 'section' },
      { text: 'Using Docker', kind: 'plain' },
      { text: '$ npm ci', kind: 'command' },
      { text: 'Downloading 100%', kind: 'plain' },
      { text: '', kind: 'plain' },
      { text: 'ERROR: Job failed: exit code 1', kind: 'error' },
    ]);
  });

  it('leaves out a section that has no title and gives nothing for an empty log', () => {
    expect(logLines('section_start:1:x\r\u001b[0K')).toEqual([]);
    expect(logLines('')).toEqual([{ text: '', kind: 'plain' }]);
  });
});
