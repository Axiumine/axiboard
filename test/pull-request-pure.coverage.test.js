// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The functions of the pull request modules that turn what GitHub sent into what the views show, called by name with the
// nodes GitHub sends: with everything there, and with each field missing, as GitHub leaves out a field of a deleted user,
// a bot or a check without a run.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const detail = require(srcPaths.file('pull-request-detail'));
const pr = require(srcPaths.file('pull-requests'));
const edits = require(srcPaths.file('pull-request-edits'));
const search = require(srcPaths.file('pull-request-search'));
const fileDiff = require(srcPaths.file('pull-request-file-diff'));

test('the reactions of a node are the groups somebody is in, with their count and whether the viewer is one of them', () => {
  assert.deepEqual(detail.reactions(null), []);
  assert.deepEqual(detail.reactions(undefined), []);
  assert.deepEqual(detail.reactions([null, { content: 'EYES' }, { content: 'HEART', reactors: { totalCount: 0 } }, { content: 'ROCKET', reactors: { totalCount: 3 }, viewerHasReacted: true }, { content: 'LAUGH', reactors: { totalCount: 1 } }]), [
    { content: 'ROCKET', count: 3, mine: true },
    { content: 'LAUGH', count: 1, mine: false },
  ]);
});

test('a review thread: its place, who resolved it, what the viewer may do, and its comments, with the gaps GitHub leaves', () => {
  const full = detail.thread({
    id: 'T1',
    path: 'src/a.ts',
    line: 12,
    originalLine: 10,
    isResolved: true,
    isOutdated: true,
    resolvedBy: { login: 'dev-one' },
    viewerCanResolve: true,
    viewerCanUnresolve: true,
    viewerCanReply: true,
    comments: { nodes: [null, { id: 'C1', body: 'Why?', diffHunk: '@@ -1 +1 @@', pullRequestReview: { id: 'R1' }, author: { login: 'dev-two', avatarUrl: 'a' } }, { id: 'C2', body: 'Because', replyTo: { id: 'C1' } }] },
  });
  assert.deepEqual([full.id, full.path, full.line, full.resolved, full.outdated, full.resolvedBy, full.reviewId, full.diffHunk], ['T1', 'src/a.ts', 12, true, true, 'dev-one', 'R1', '@@ -1 +1 @@']);
  assert.deepEqual(full.can, { resolve: true, unresolve: true, reply: true });
  assert.deepEqual(
    full.comments.map((c) => [c.id, c.kind, c.author, c.replyTo]),
    [
      ['C1', 'review-comment', 'dev-two', null],
      ['C2', 'review-comment', 'ghost', 'C1'],
    ],
  );
  const sparse = detail.thread({ id: 'T2', originalLine: 7 });
  assert.deepEqual([sparse.path, sparse.line, sparse.resolved, sparse.outdated, sparse.resolvedBy, sparse.reviewId, sparse.diffHunk, sparse.comments], ['', 7, false, false, null, null, '', []]);
  assert.equal(detail.thread({ id: 'T3' }).line, null);
});

test('the reviewers: those who reviewed with their latest state, those asked as requested, a team and a bot, and asking again after a review counts as asked', () => {
  const list = detail.reviewers({
    latestReviews: { nodes: [null, { state: 'APPROVED', author: { login: 'ann', avatarUrl: 'x' } }, { author: { login: 'bob' } }, { state: 'APPROVED' }] },
    reviewRequests: {
      nodes: [
        null,
        { requestedReviewer: null },
        { requestedReviewer: { __typename: 'User', login: 'ann', avatarUrl: 'x' } },
        { requestedReviewer: { __typename: 'Team', name: 'Core', slug: 'core' } },
        { requestedReviewer: { __typename: 'Bot', login: 'robot' } },
        { requestedReviewer: { __typename: 'Team', slug: 'only-slug' } },
      ],
    },
  });
  assert.deepEqual(
    list.map((who) => [who.kind, who.login, who.state]),
    [
      ['user', 'ann', 'REQUESTED'],
      ['user', 'bob', 'COMMENTED'],
      ['team', 'core', 'REQUESTED'],
      ['bot', 'robot', 'REQUESTED'],
      ['team', 'only-slug', 'REQUESTED'],
    ],
  );
  assert.equal(list.find((who) => who.login === 'only-slug').name, 'only-slug');
  assert.deepEqual(detail.reviewers({}), []);
});

test('the head of a pull request: what it is, what the viewer may do and the gaps GitHub leaves', () => {
  const sparse = detail.pullRequestHead({ id: 'PR_1', number: 7, state: 'OPEN' });
  assert.deepEqual([sparse.title, sparse.author, sparse.avatar, sparse.association, sparse.mergeStateStatus, sparse.mergeable, sparse.comments, sparse.commitCount, sparse.reviewDecision, sparse.checks, sparse.pendingReviewId], ['', 'ghost', null, 'NONE', 'UNKNOWN', 'UNKNOWN', 0, 0, null, null, null]);
  assert.deepEqual(sparse.assignees.concat(sparse.labels, sparse.reviewers, sparse.reactions), []);
  const full = detail.pullRequestHead({
    id: 'PR_1',
    number: 7,
    title: 'T',
    url: 'u',
    state: 'OPEN',
    isDraft: true,
    body: 'b',
    bodyHTML: '<p>b</p>',
    author: { login: 'ann', avatarUrl: 'a' },
    authorAssociation: 'OWNER',
    createdAt: 'c',
    lastEditedAt: 'e',
    viewerDidAuthor: true,
    viewerCanUpdate: true,
    mergeStateStatus: 'CLEAN',
    mergeable: 'MERGEABLE',
    totalCommentsCount: 4,
    allCommits: { totalCount: 2 },
    reviewDecision: 'APPROVED',
    headRefName: 'f',
    headRefOid: 'o',
    baseRefName: 'main',
    isCrossRepository: true,
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'SUCCESS' } } }] },
    pendingReviews: { nodes: [{ id: 'PRR_1' }] },
    assignees: { nodes: [null, { id: 'U1', login: 'ann' }] },
    labels: { nodes: [null, { id: 'L1', name: 'bug' }] },
  });
  assert.deepEqual([full.isDraft, full.author, full.checks, full.pendingReviewId, full.commitCount, full.crossRepository], [true, 'ann', 'SUCCESS', 'PRR_1', 2, true]);
  assert.deepEqual(full.assignees, [{ id: 'U1', login: 'ann', avatar: null }]);
  assert.deepEqual(full.labels, [{ id: 'L1', name: 'bug', color: '', description: '' }]);
});

test('a check: a run with its workflow and app, a status, and what is neither; the bucket of each state', () => {
  assert.equal(detail.checkOf(null), null);
  assert.equal(detail.checkOf({ __typename: 'Other' }), null);
  const run = detail.checkOf({
    __typename: 'CheckRun',
    databaseId: 9,
    name: 'build',
    title: 'Build',
    status: 'COMPLETED',
    conclusion: 'SUCCESS',
    startedAt: 's',
    completedAt: 'c',
    detailsUrl: 'u',
    isRequired: true,
    checkSuite: { app: { name: 'GitHub Actions' }, workflowRun: { databaseId: 5, event: 'push', workflow: { name: 'CI' } } },
  });
  assert.deepEqual([run.kind, run.id, run.group, run.app, run.runId, run.event, run.bucket, run.required, run.actions], ['run', 9, 'CI', 'GitHub Actions', 5, 'push', 'pass', true, true]);
  const bare = detail.checkOf({ __typename: 'CheckRun' });
  assert.deepEqual([bare.id, bare.name, bare.group, bare.status, bare.conclusion, bare.bucket, bare.actions, bare.startedAt], [null, '', '', 'QUEUED', null, 'pending', false, null]);
  const external = detail.checkOf({ __typename: 'CheckRun', status: 'COMPLETED', conclusion: 'FAILURE', checkSuite: { app: { name: 'Other CI' } } });
  assert.deepEqual([external.group, external.bucket, external.actions], ['Other CI', 'fail', false]);
  const status = detail.checkOf({ __typename: 'StatusContext', context: 'ci/x', description: 'd', state: 'FAILURE', createdAt: 'c', targetUrl: 't', isRequired: true });
  assert.deepEqual([status.kind, status.name, status.bucket, status.url, status.required], ['status', 'ci/x', 'fail', 't', true]);
  assert.equal(detail.checkOf({ __typename: 'StatusContext' }).status, 'PENDING');
  for (const [args, bucket] of [
    [['status', 'SUCCESS', null], 'pass'],
    [['status', 'ERROR', null], 'fail'],
    [['status', 'EXPECTED', null], 'pending'],
    [['run', 'IN_PROGRESS', null], 'pending'],
    [['run', 'COMPLETED', 'NEUTRAL'], 'pass'],
    [['run', 'COMPLETED', 'SKIPPED'], 'skipped'],
    [['run', 'COMPLETED', 'CANCELLED'], 'cancelled'],
    [['run', 'COMPLETED', 'STALE'], 'pending'],
    [['run', 'COMPLETED', 'TIMED_OUT'], 'fail'],
  ])
    assert.equal(detail.checkBucket(...args), bucket, args.join('/'));
});

test('a job id is a whole number above zero that a number can hold exactly', () => {
  assert.equal(detail.validJobId(12), 12);
  assert.equal(detail.validJobId('12'), 12);
  for (const bad of [0, -1, 1.5, 'x', undefined, 2 ** 60]) assert.equal(detail.validJobId(bad), null, String(bad));
});

test('a timeline: a ghost author, a bot reviewer, every kind of event with the fields it has and the ones it lacks', () => {
  const at = '2026-01-01T00:00:00Z';
  const event = (typename, extra = {}) => detail.timelineItem({ __typename: typename, createdAt: at, ...extra });
  assert.equal(detail.timelineItem(null), null);
  assert.equal(detail.timelineItem({}), null);
  assert.equal(event('SomethingNew'), null);
  assert.deepEqual(event('ClosedEvent'), { kind: 'event', type: 'closed', actor: 'ghost', createdAt: at });
  assert.deepEqual(event('RenamedTitleEvent'), { kind: 'event', type: 'renamed', actor: 'ghost', createdAt: at, from: '', to: '' });
  assert.deepEqual(event('BaseRefChangedEvent'), { kind: 'event', type: 'base-changed', actor: 'ghost', createdAt: at, from: '', to: '' });
  assert.deepEqual(event('MergedEvent', { mergeCommit: { abbreviatedOid: 'abc1234' }, mergeRefName: 'main' }), { kind: 'event', type: 'merged', actor: 'ghost', createdAt: at, commit: 'abc1234', to: 'main' });
  assert.deepEqual(event('MergedEvent'), { kind: 'event', type: 'merged', actor: 'ghost', createdAt: at, commit: '', to: '' });
  assert.equal(event('ReviewRequestedEvent', { requestedReviewer: { __typename: 'User', login: 'ann' } }).subject, 'ann');
  assert.equal(event('ReviewRequestRemovedEvent').subject, 'someone');
  assert.deepEqual(event('LabeledEvent').label, { name: '', color: '' });
  assert.equal(event('AssignedEvent', { assignee: { login: 'ann' } }).subject, 'ann');
  assert.equal(event('UnassignedEvent').subject, 'ghost');
  assert.equal(event('ReviewDismissedEvent', { actor: { login: 'ann' } }).actor, 'ann');
  assert.equal(event('HeadRefRestoredEvent').type, 'branch-restored');
  const review = detail.timelineItem({ __typename: 'PullRequestReview', id: 'R', createdAt: at });
  assert.deepEqual([review.kind, review.state, review.submittedAt, review.association], ['review', 'COMMENTED', at, 'NONE']);
  assert.equal(detail.timelineItem({ __typename: 'PullRequestReview', id: 'R', state: 'APPROVED', submittedAt: 's' }).submittedAt, 's');
  const commit = detail.timelineItem({ __typename: 'PullRequestCommit', commit: { oid: 'abcdef0123456789', author: { name: 'Dev' } } });
  assert.deepEqual([commit.short, commit.author, commit.checks, commit.url, commit.headline], ['abcdef0', 'Dev', null, '', '']);
  assert.equal(detail.timelineItem({ __typename: 'PullRequestCommit' }).author, 'unknown');
  const hidden = detail.timelineItem({ __typename: 'IssueComment', id: 'C', isMinimized: true });
  assert.equal(hidden.minimized, 'hidden');
  assert.equal(detail.timelineItem({ __typename: 'IssueComment', id: 'C', isMinimized: true, minimizedReason: 'OFF_TOPIC' }).minimized, 'off_topic');
  assert.equal(detail.timelineItem({ __typename: 'IssueComment', id: 'C', author: { login: 'ann', avatarUrl: 'a' } }).avatar, 'a');
});

test('the lists of checks keep the latest run of each, and the ones without a start time compare by id', () => {
  const run = (id, startedAt, extra = {}) => ({ kind: 'run', group: 'g', name: 'n', event: 'push', id, startedAt, ...extra });
  assert.deepEqual(
    detail.latestChecks([run(1, 'a'), run(2, 'b')]).map((c) => c.id),
    [2],
  );
  assert.deepEqual(
    detail.latestChecks([run(2, 'b'), run(1, 'a')]).map((c) => c.id),
    [2],
  );
  assert.deepEqual(
    detail.latestChecks([run(3, null), run(4, null), run(null, null)]).map((c) => c.id),
    [4],
  );
  assert.deepEqual(
    detail.latestChecks([run(1, 'a'), { ...run(2, 'a'), name: 'other' }]).map((c) => c.id),
    [1, 2],
  );
});

test('a pull request as the list shows it, with the gaps GitHub leaves, and the merge methods of a repository', () => {
  const bare = pr.normalizePullRequest({ number: 3, state: 'OPEN' });
  assert.deepEqual([bare.id, bare.title, bare.author, bare.authorAvatar, bare.head, bare.additions, bare.mergeable, bare.reviewDecision, bare.checks, bare.viewerCanUpdate], ['', '', 'ghost', null, '', 0, 'UNKNOWN', null, null, false]);
  const full = pr.normalizePullRequest({
    id: 'PR',
    number: 3,
    title: 'T',
    state: 'MERGED',
    isDraft: true,
    author: { login: 'ann', avatarUrl: 'a' },
    headRefName: 'f',
    headRefOid: 'o',
    baseRefName: 'main',
    isCrossRepository: true,
    additions: 5,
    deletions: 2,
    changedFiles: 3,
    mergeable: 'MERGEABLE',
    reviewDecision: 'APPROVED',
    viewerDidAuthor: true,
    commits: { nodes: [{ commit: { statusCheckRollup: { state: 'FAILURE' } } }] },
  });
  assert.deepEqual([full.author, full.authorAvatar, full.checks, full.crossRepository, full.changedFiles], ['ann', 'a', 'FAILURE', true, 3]);
  assert.match(pr.LIST_QUERY, /pullRequests/);
  const settings = pr.repositoryInfo({ mergeCommitAllowed: true, squashMergeAllowed: true, rebaseMergeAllowed: false, viewerDefaultMergeMethod: 'SQUASH', viewerPermission: 'WRITE', deleteBranchOnMerge: true });
  assert.deepEqual([settings.mergeMethods, settings.defaultMethod, settings.canWrite, settings.deleteBranchOnMerge], [['merge', 'squash'], 'squash', true, true]);
  const none = pr.repositoryInfo({});
  assert.deepEqual([none.nameWithOwner, none.permission, none.mergeMethods, none.defaultMethod, none.canWrite], ['', null, [], null, false]);
  assert.equal(pr.repositoryInfo({ squashMergeAllowed: true, viewerDefaultMergeMethod: 'rebase' }).defaultMethod, 'squash');
});

test('what GitHub refuses in a change is said in plainer words, and the rest as GitHub says it', () => {
  assert.equal(edits.editFailure({ error: 'Can not approve your own pull request' }).error, 'You cannot approve your own pull request.');
  assert.equal(edits.editFailure({ error: 'Can not request changes on your own pull request' }).error, 'You cannot request changes on your own pull request.');
  assert.match(edits.editFailure({ error: 'User can only have one pending review per pull request' }).error, /pending review/);
  assert.deepEqual(edits.editFailure({ error: 'Could not resolve to a node with the global id' }).code, 'not-found');
  assert.match(edits.editFailure({ error: 'Head branch was modified. Review and try the merge again.', code: 'gh-failed' }).error, /New commits reached the branch/);
  assert.deepEqual(edits.editFailure({ error: 'something else', code: 'gh-failed' }), { error: 'something else', code: 'gh-failed' });
  assert.deepEqual(edits.editFailure(null), null);
});

test('the numbers asked for in a search are 1 to 20 pull request numbers, once each; the texts of one are listed with what was cut', () => {
  assert.equal(search.MAX_NUMBERS, 20);
  assert.deepEqual(search.validNumbers([3, '4', 3]), [3, 4]);
  for (const bad of [null, [], 'x', [0], ['x'], Array.from({ length: 21 }, (_, i) => i + 1)]) assert.equal(search.validNumbers(bad), null);
  assert.match(search.textsQuery(2), /\$n0: Int!, \$n1: Int!/);
  assert.match(search.FILES_QUERY, /pageInfo/);
  const item = search.textsOf({
    number: 7,
    updatedAt: 'u',
    body: 'Body',
    comments: { totalCount: 3, nodes: [{ body: 'one' }, { body: '  ' }, null, { body: 5 }] },
    reviews: { totalCount: 1, nodes: [{ body: 'review' }] },
    reviewThreads: { totalCount: 1, nodes: [null, { comments: { totalCount: 2, nodes: [{ body: 'thread' }] } }] },
    files: { nodes: [{ path: 'a.ts' }, { path: '' }, null, { path: 5 }, { path: 'b.ts' }] },
  });
  assert.deepEqual([item.number, item.body, item.comments, item.files, item.truncated], [7, 'Body', ['one', 'review', 'thread'], ['a.ts', 'b.ts'], true]);
  const empty = search.textsOf({ number: 8 });
  assert.deepEqual([empty.updatedAt, empty.body, empty.comments, empty.files, empty.truncated], [null, '', [], [], false]);
});

test('the diff of two texts, by git, is the hunks only', async () => {
  const hunks = await fileDiff.diffBytes(Buffer.from('one\ntwo\n'), Buffer.from('one\n2\n'));
  assert.match(hunks, /^@@ /);
  assert.match(hunks, /-two\n\+2$/);
  assert.equal(await fileDiff.diffBytes(Buffer.from('same\n'), Buffer.from('same\n')), '');
});
