// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
const test = require('node:test');
const assert = require('node:assert/strict');

const {
  approvalText,
  errorTitle,
  eventLine,
  failureText,
  FILE_MARKS,
  gitlabOffered,
  labelColor,
  MR_ACTION_COPY,
  MR_STATES,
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
  positionText,
  statusProblem,
  webAddress,
} = require('../shared/src/gitlab-model.ts');
const {
  bucketOf,
  deleteArtifactsAsk,
  deletePipelineAsk,
  durationText,
  ERASE_JOB_ASK,
  isFinished,
  PIPELINE_SOURCES,
  PIPELINE_STATUSES,
  sourceWords,
  gitlabEntry,
  gitlabLine,
  gitlabPage,
  isActive,
  ISSUE_ACTION_COPY,
  issueAction,
  issueEventLine,
  JOB_ACTION_COPY,
  jobActions,
  jobCounts,
  logLines,
  PIPELINE_ACTION_COPY,
  pipelineActions,
  pipelineTitle,
  pollDelay,
  statusWords,
} = require('../shared/src/gitlab-ci-model.ts');

const { describe, it } = test;

const person = { id: 1, username: 'ann', name: 'Ann', avatar: null };

const row = (extra = {}) => ({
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

const head = (extra = {}) => ({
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
    assert.equal(gitlabOffered(undefined), false);
    assert.equal(gitlabOffered({ state: 'ready', target, hosts: [] }), true);
    assert.equal(gitlabOffered({ state: 'signed-out', target, hosts: [], error: 'Sign in' }), true);
    assert.equal(gitlabOffered({ state: 'glab-missing', error: 'no glab' }), false);
    assert.equal(gitlabOffered({ state: 'no-project', error: 'x', otherHosts: [], hosts: [] }), false);
    assert.equal(gitlabOffered({ error: 'x' }), false);
  });

  it('says what is missing in place of the lists', () => {
    const cases = [
      [undefined, null],
      [{ state: 'ready', target, hosts: [] }, null],
      [{ state: 'glab-missing', error: 'Install glab' }, 'GitLab CLI missing'],
      [{ state: 'no-project', error: 'x', otherHosts: [], hosts: [] }, 'No GitLab remote'],
      [{ state: 'signed-out', target, hosts: [], error: 'Sign in to gitlab.com' }, 'Not signed in'],
      [{ state: 'failed', error: 'git broke', code: 'git-failed' }, 'GitLab did not answer'],
      [{ error: 'Slow down', code: 'rate-limited' }, 'GitLab is limiting requests'],
      [{}, 'GitLab did not answer'],
    ];
    for (const [status, title] of cases) assert.equal(statusProblem(status)?.title ?? null, title);
    assert.equal(statusProblem({ state: 'signed-out', target, hosts: [], error: 'Sign in to gitlab.com' })?.text, 'Sign in to gitlab.com');
    assert.equal(statusProblem({})?.text, 'GitLab could not be read.');
  });

  it('words errors and addresses', () => {
    assert.equal(errorTitle('forbidden'), 'Not allowed');
    assert.equal(errorTitle('nope'), 'GitLab did not answer');
    assert.equal(errorTitle(undefined), 'GitLab did not answer');
    assert.equal(failureText({ error: 'Boom' }, 'x'), 'Boom');
    assert.equal(failureText(undefined, 'fallback'), 'fallback');
    assert.equal(webAddress('https://gitlab.com/x'), 'https://gitlab.com/x');
    assert.equal(webAddress('http://gitlab.com/x'), null);
    assert.equal(webAddress(null), null);
    assert.equal(labelColor('ff8800'), '#ff8800');
    assert.equal(labelColor('red'), null);
    assert.equal(parseGitlabView('issues'), 'issues');
    assert.equal(parseGitlabView('x'), 'mrs');
    assert.deepEqual(noticeOf({ ok: true, message: 'Merged.' }, 'Done.', 'x'), { kind: 'ok', text: 'Merged.' });
    assert.deepEqual(noticeOf({ ok: true }, 'Done.', 'x'), { kind: 'ok', text: 'Done.' });
    assert.deepEqual(noticeOf({ error: 'No' }, 'Done.', 'x'), { kind: 'error', text: 'No' });
    assert.deepEqual(noticeOf({}, 'Done.', 'It failed'), { kind: 'error', text: 'It failed' });
  });
});

describe('merge requests', () => {
  it("tells a merge request's kind", () => {
    assert.equal(mrKind(row()), 'open');
    assert.equal(mrKind(row({ draft: true })), 'draft');
    assert.equal(mrKind(row({ state: 'merged' })), 'merged');
    assert.equal(mrKind(row({ state: 'closed' })), 'closed');
    assert.equal(mrKind(row({ state: 'locked' })), 'closed');
  });

  it('marks a row with what blocks it', () => {
    assert.deepEqual(mrBadges(row()), [{ text: 'Ready to merge', tone: 'good' }]);
    assert.deepEqual(mrBadges(row({ state: 'merged' })), []);
    assert.deepEqual(mrBadges(row({ draft: true, hasConflicts: true, approval: { approved: false, left: 1 } })), [
      { text: 'Draft', tone: 'muted' },
      { text: 'Conflicts', tone: 'bad' },
      { text: '1 approval left', tone: 'warn' },
    ]);
    assert.deepEqual(mrBadges(row({ mergeability: { code: 'ci_still_running', text: 'The pipeline is still running', tone: 'wait' }, approval: { approved: true, left: 0 } })), [
      { text: 'The pipeline is still running', tone: 'warn' },
      { text: 'Approved', tone: 'good' },
    ]);
    assert.deepEqual(mrBadges(row({ approval: { approved: false, left: 2 }, mergeability: { code: '', text: '', tone: 'none' } })), [{ text: '2 approvals left', tone: 'warn' }]);
    assert.deepEqual(mrBadges(row({ mergeability: { code: 'x', text: 'Odd', tone: 'blocked' } })), [{ text: 'Odd', tone: 'bad' }]);
  });

  it('counts the merge requests of a state', () => {
    const counts = { opened: 3, merged: 40, closed: null, all: null };
    assert.equal(mrCountText(counts, 'opened'), '3 open');
    assert.equal(mrCountText(counts, 'merged'), '40 merged');
    assert.equal(mrCountText(counts, 'closed'), '');
    assert.equal(mrCountText(undefined, 'opened'), '');
  });

  it('says whether a merge request can be merged here, and why not', () => {
    assert.deepEqual(mergeAdvice(head()), { allowed: true, reason: null, auto: false });
    assert.deepEqual(mergeAdvice(head({ state: 'merged' })), { allowed: false, reason: 'It is merged.', auto: false });
    assert.match(mergeAdvice(head({ draft: true })).reason, /draft/);
    assert.match(mergeAdvice(head({ canMerge: false })).reason, /cannot merge/);
    assert.match(mergeAdvice(head({ hasConflicts: true })).reason, /conflicts/);
    assert.match(mergeAdvice(head({ rebaseInProgress: true })).reason, /rebase/);
    const running = head({ mergeability: { code: 'ci_still_running', text: 'The pipeline is still running', tone: 'wait' } });
    assert.deepEqual(mergeAdvice(running), { allowed: true, reason: null, auto: true });
    assert.equal(mergeAdvice({ ...running, mergeWhenPipelineSucceeds: true }).auto, false);
    assert.deepEqual(mergeAdvice(head({ mergeability: { code: 'need_rebase', text: 'It needs a rebase', tone: 'blocked' } })), { allowed: true, reason: 'It needs a rebase', auto: false });
  });

  it('builds what edit-gitlab-merge-request takes', () => {
    assert.deepEqual(mrEditParams('merge', head()), { kind: 'merge', iid: 12, sha: 'a'.repeat(40) });
    assert.deepEqual(mrEditParams('merge-auto', head({ squash: true, removeSourceBranch: true, sha: '' })), {
      kind: 'merge',
      iid: 12,
      squash: true,
      removeSourceBranch: true,
      whenPipelineSucceeds: true,
    });
    // What was chosen is said whole, over what the merge request asks for.
    const chosen = { squash: false, removeSourceBranch: false };
    assert.deepEqual(mrEditParams('merge', head({ squash: true }), chosen), { kind: 'merge', iid: 12, sha: 'a'.repeat(40), ...chosen, whenPipelineSucceeds: false });
    assert.deepEqual(mrEditParams('merge-auto', head({ sha: '' }), { ...chosen, squash: true }), { kind: 'merge', iid: 12, squash: true, removeSourceBranch: false, whenPipelineSucceeds: true });
    assert.deepEqual(mrEditParams('approve', head()), { kind: 'approve', iid: 12, sha: 'a'.repeat(40) });
    assert.deepEqual(mrEditParams('approve', head({ sha: '' })), { kind: 'approve', iid: 12 });
    assert.deepEqual(mrEditParams('draft', head({ title: 'Fix login' })), { kind: 'draft', iid: 12, title: 'Fix login', draft: true });
    assert.deepEqual(mrEditParams('ready', head({ title: 'Draft: Fix login' })), { kind: 'draft', iid: 12, title: 'Draft: Fix login', draft: false });
    assert.deepEqual(mrEditParams('close', head()), { kind: 'close', iid: 12 });
    assert.deepEqual(mrEditParams('rebase', head()), { kind: 'rebase', iid: 12 });
    for (const action of Object.keys(MR_ACTION_COPY)) assert.ok(MR_ACTION_COPY[action].confirm);
  });

  it('offers what the account may do', () => {
    const approvals = (extra = {}) => ({ approved: false, required: 1, left: 1, approvedBy: [], userHasApproved: false, userCanApprove: true, ...extra });
    assert.deepEqual(mrActions(head(), approvals()), ['approve', 'draft', 'close']);
    assert.deepEqual(mrActions(head({ draft: true, divergedCommits: 2 }), approvals({ userCanApprove: false })), ['ready', 'rebase', 'close']);
    assert.deepEqual(mrActions(head(), approvals({ userHasApproved: true })), ['unapprove', 'draft', 'close']);
    assert.deepEqual(mrActions(head(), null), ['draft', 'close']);
    assert.deepEqual(mrActions(head({ state: 'closed' }), null), ['reopen']);
    assert.deepEqual(mrActions(head({ state: 'merged' }), null), []);
  });

  it('reads a part of the answer', () => {
    const answer = { ok: true, part: 'pipelines', pipelines: [] };
    assert.deepEqual(mrPart(answer, 'pipelines')?.pipelines, []);
    assert.equal(mrPart(answer, 'changes'), null);
    assert.equal(mrPart({ error: 'x' }, 'pipelines'), null);
    assert.equal(mrPart(undefined, 'pipelines'), null);
  });

  it('counts threads and words the timeline', () => {
    const note = { id: 1, author: person, createdAt: null, updatedAt: null, edited: false, body: 'x', mine: false, resolvable: true, resolved: false };
    const thread = (resolved, resolvable = true) => ({ kind: 'thread', id: 'a1', resolvable, resolved, resolvedBy: null, resolvedAt: null, notes: [note], position: null });
    assert.equal(openThreads([thread(false), thread(true), thread(false, false), { kind: 'note', id: 'n1', discussionId: 'd', note }]), 1);
    assert.equal(eventLine({ kind: 'event', id: 'n2', type: 'approved', actor: person, createdAt: null, body: 'approved this merge request' }), 'Ann approved this merge request');
    assert.equal(eventLine({ kind: 'event', id: 'n2', type: 'x', actor: { ...person, name: '' }, createdAt: null, body: 'merged' }), 'ann merged');
    const commits = 'added 1 commit\n\n894177636720ff2a0b4d9101d3def154d778d27f - first c\n\n[Compare with previous version](/team/sub/widgets/-/merge_requests/3/diffs)';
    assert.equal(eventLine({ kind: 'event', id: 'n3', type: 'commit', actor: person, createdAt: null, body: commits }), 'Ann added 1 commit');
    assert.equal(eventLine({ kind: 'event', id: 'n4', type: 'x', actor: person, createdAt: null, body: '\n  \nmarked as ready\nmore' }), 'Ann marked as ready');
    assert.equal(eventLine({ kind: 'event', id: 'n5', type: 'x', actor: person, createdAt: null, body: '' }), 'Ann');
    assert.equal(positionText(null), '');
    assert.equal(positionText({ path: 'a.ts', oldLine: 3, newLine: null }), 'a.ts:3');
    assert.equal(positionText({ path: 'a.ts', oldLine: 3, newLine: 5 }), 'a.ts:5');
    assert.equal(positionText({ path: 'a.ts', oldLine: null, newLine: null }), 'a.ts');
  });
});

describe('issues', () => {
  const issue = (extra = {}, can = {}) => ({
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
    assert.equal(issueAction(issue()), 'close');
    assert.equal(issueAction(issue({}, { close: false })), null);
    assert.equal(issueAction(issue({ state: 'CLOSED' })), 'reopen');
    assert.equal(issueAction(issue({ state: 'CLOSED' }, { reopen: false })), null);
    assert.equal(ISSUE_ACTION_COPY.close.destructive, true);
  });

  it('puts a row, the head and a note in the shape the app draws', () => {
    const person = { id: '1', login: 'bob', name: 'Bob', avatar: null };
    const milestone = { id: 'm', number: 1, title: '1.0', dueOn: null, state: 'active' };
    const row = {
      number: 7,
      title: 'A bug',
      url: '',
      state: 'CLOSED',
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
    assert.partialDeepStrictEqual(gitlabLine(row), { open: false, at: '2026-12-01', assignees: ['bob'], confidential: true });
    assert.partialDeepStrictEqual(gitlabLine({ ...row, state: 'OPEN', updatedAt: '2026-12-02' }), { open: true, at: '2026-12-02' });
    assert.partialDeepStrictEqual(gitlabPage(issue()), { open: true, byline: '#7 · ann', marks: '', facts: [] });
    assert.partialDeepStrictEqual(gitlabPage(issue({ reference: 'acme/widgets#7', locked: true, assignees: [person], milestone, dueDate: '2026-12-31' })), {
      byline: 'acme/widgets#7 · ann',
      marks: ' · locked',
      facts: ['Assigned to bob', 'Milestone: 1.0', 'Due 2026-12-31'],
    });
    const { message } = issue();
    assert.partialDeepStrictEqual(gitlabEntry(message, 0), { kind: 'comment', key: 'mdescription', byline: 'Ann', marks: '', reactions: '' });
    assert.partialDeepStrictEqual(gitlabEntry({ ...message, authorName: '', editedAt: 'x', internal: true, reactions: [{ name: 'thumbsup', count: 2, mine: false, mineId: null, users: [] }] }, 0), {
      byline: 'ann',
      marks: ' · edited · internal',
      reactions: ':thumbsup: 2',
    });
  });

  it('words an event', () => {
    const event = { kind: 'event', type: 'closed', actor: 'ann', createdAt: null };
    assert.partialDeepStrictEqual(gitlabEntry(event, 3), { kind: 'event', key: 'e3', text: issueEventLine(event), at: event.createdAt });
    assert.equal(issueEventLine(event), 'ann closed this issue');
    assert.equal(issueEventLine({ ...event, type: 'label', message: 'added the bug label', subject: 'now' }), 'ann added the bug label now');
    assert.equal(issueEventLine({ ...event, type: 'moved-to' }), 'ann moved to');
  });

  it('words the events GitLab 19 sends for a rename, a due date and a lock', () => {
    const event = { kind: 'event', type: 'renamed', actor: 'ann', createdAt: null };
    assert.equal(issueEventLine({ ...event, from: 'Docs are stale', to: 'Docs' }), 'ann changed the title from Docs are stale to Docs');
    assert.equal(issueEventLine(event), 'ann changed the title');
    assert.equal(issueEventLine({ ...event, type: 'due', subject: 'January 15, 2027' }), 'ann changed the due date to January 15, 2027');
    assert.equal(issueEventLine({ ...event, type: 'locked' }), 'ann locked the discussion');
    assert.equal(issueEventLine({ ...event, type: 'public' }), 'ann made this issue visible to everyone');
  });
});

describe('pipelines and jobs', () => {
  it('sorts statuses into the few GitLab shows', () => {
    assert.equal(bucketOf('success'), 'success');
    assert.equal(bucketOf('canceling'), 'running');
    assert.equal(bucketOf('waiting_for_resource'), 'pending');
    assert.equal(bucketOf('manual'), 'manual');
    assert.equal(bucketOf('something-new'), 'pending');
    assert.equal(statusWords('success'), 'Passed');
    assert.equal(statusWords('waiting_for_resource'), 'Waiting for a resource');
    assert.equal(statusWords('odd_state'), 'odd state');
    assert.equal(statusWords(''), 'Unknown');
  });

  it('reads again while a pipeline or a job goes, and a failed read too', () => {
    for (const status of ['created', 'pending', 'running', 'canceling', 'scheduled', 'preparing', 'waiting_for_resource']) assert.equal(isActive(status), true);
    for (const status of ['success', 'failed', 'canceled', 'skipped', 'manual']) assert.equal(isActive(status), false);
    assert.equal(pollDelay(true), 5000);
    assert.equal(pollDelay(false), false);
    assert.equal(pollDelay(false, true), 5000);
  });

  it('writes durations as GitLab does', () => {
    assert.equal(durationText(9), '9s');
    assert.equal(durationText(125), '2m 5s');
    assert.equal(durationText(7384), '2h 3m');
    assert.equal(durationText(0), '0s');
    assert.equal(durationText(null), '');
    assert.equal(durationText(undefined), '');
    assert.equal(durationText(-1), '');
    assert.equal(durationText(Number.NaN), '');
  });

  it('titles a pipeline and offers what it may do', () => {
    assert.equal(pipelineTitle({ id: 5, name: 'Nightly', ref: 'main', mrIid: null }), '#5 Nightly');
    assert.equal(pipelineTitle({ id: 5, name: null, ref: 'refs/merge-requests/12/head', mrIid: 12 }), '#5 Merge request !12');
    assert.equal(pipelineTitle({ id: 5, name: null, ref: 'main', mrIid: null }), '#5 main');
    assert.deepEqual(pipelineActions({ status: 'running' }), ['cancel']);
    assert.deepEqual(pipelineActions({ status: 'failed' }), ['retry']);
    assert.deepEqual(pipelineActions({ status: 'canceled' }), ['retry']);
    assert.deepEqual(pipelineActions({ status: 'success' }), []);
    assert.deepEqual(jobActions({ status: 'manual' }), ['play-job']);
    assert.deepEqual(jobActions({ status: 'running' }), ['cancel-job']);
    assert.deepEqual(jobActions({ status: 'failed' }), ['retry-job']);
    assert.deepEqual(jobActions({ status: 'skipped' }), []);
  });

  it('counts the jobs', () => {
    const job = (status, allowFailure = false) => ({ status, allowFailure });
    assert.equal(jobCounts([{ jobs: [job('success'), job('failed'), job('failed', true), job('running')] }, { jobs: [job('pending')] }]), '5 jobs, 1 failed, 1 running, 1 waiting');
    assert.equal(jobCounts([{ jobs: [job('success')] }]), '1 job');
    assert.equal(jobCounts([{ jobs: [job('pending'), job('created')] }]), '2 jobs, 2 waiting');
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
    assert.deepEqual(logLines(raw), [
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
    assert.deepEqual(logLines('section_start:1:x\r\u001b[0K'), []);
    assert.deepEqual(logLines(''), [{ text: '', kind: 'plain' }]);
  });
});

describe('what a merge request and a pipeline say', () => {
  const approvals = (approved, left, names) => ({ approved, left, approvedBy: names.map((username) => ({ ...person, username })), userCanApprove: false, userHasApproved: false });

  it('says who approved, or how many approvals are still needed', () => {
    // Nobody approved and none is needed: GitLab calls that approved too, and there is nothing to say.
    assert.equal(approvalText(approvals(true, 0, [])), null);
    assert.equal(approvalText(approvals(true, 0, ['ann', 'bob'])), 'Approved · ann, bob');
    assert.equal(approvalText(approvals(false, 1, [])), '1 approval needed');
    assert.equal(approvalText(approvals(false, 2, ['ann'])), '2 approvals needed · ann');
  });

  it('keeps the mark of a mergeability a newer computer sends, muted', () => {
    assert.deepEqual(mrBadges(row({ mergeability: { code: 'new', text: 'Something new', tone: 'unheard-of' } })), [{ text: 'Something new', tone: 'muted' }]);
  });

  it('names the states of the list and the marks of changed files', () => {
    assert.deepEqual(
      MR_STATES.map((state) => [state.key, state.label]),
      [
        ['opened', 'Open'],
        ['merged', 'Merged'],
        ['closed', 'Closed'],
        ['all', 'All'],
      ],
    );
    assert.deepEqual(FILE_MARKS, { added: 'A', deleted: 'D', renamed: 'R', modified: 'M' });
  });

  it('asks before each action of a pipeline and of a job in its own words', () => {
    assert.deepEqual(
      ['running', 'failed'].flatMap((status) => pipelineActions({ status })).map((action) => PIPELINE_ACTION_COPY[action].confirm),
      ['Cancel pipeline', 'Retry'],
    );
    assert.deepEqual(
      ['manual', 'running', 'success'].flatMap((status) => jobActions({ status })).map((action) => JOB_ACTION_COPY[action].confirm),
      ['Run', 'Cancel job', 'Run again'],
    );
  });
});

describe('what is over, and what is asked before it is deleted', () => {
  it('a job is over once it passed, failed, was canceled or skipped', () => {
    assert.deepEqual(PIPELINE_STATUSES.filter(isFinished), ['success', 'failed', 'canceled', 'skipped']);
  });

  it('the question names the pipeline as GitLab does, or the job', () => {
    assert.match(deletePipelineAsk({ id: 700, iid: 7 }).text, /delete pipeline #7, with its jobs, logs and artifacts\? This cannot be undone\.$/);
    assert.match(deletePipelineAsk({ id: 700, iid: null }).text, /delete pipeline #700,/);
    assert.equal(deleteArtifactsAsk({ name: 'build' }).text, 'Delete the artifacts of build? They cannot be recovered.');
    assert.match(ERASE_JOB_ASK.text, /cannot be undone/);
  });

  it('what started a pipeline has words, known or not', () => {
    assert.deepEqual(PIPELINE_SOURCES.slice(0, 3).map(sourceWords), ['Push', 'Merge request', 'Run from the web']);
    assert.deepEqual([sourceWords('ondemand_dast_scan'), sourceWords('')], ['Ondemand dast scan', 'Unknown']);
  });
});
