// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { pullRequest, SHA, setup, detail, DIR } = require('./helpers/pull-request-detail-world');

const reactionGroups = [
  { content: 'THUMBS_UP', viewerHasReacted: true, reactors: { totalCount: 2 } },
  { content: 'HEART', viewerHasReacted: false, reactors: { totalCount: 0 } },
];

function comment(id, extra = {}) {
  return {
    __typename: 'IssueComment',
    id,
    url: `https://github.com/acme/widgets/pull/7#issuecomment-${id}`,
    body: 'Looks **good**',
    bodyHTML: '<p>Looks <strong>good</strong></p>',
    createdAt: '2026-01-02T10:00:00Z',
    lastEditedAt: null,
    authorAssociation: 'MEMBER',
    author: { login: 'dev-two', avatarUrl: 'https://avatars.example/dev-two' },
    viewerCanUpdate: true,
    viewerCanDelete: true,
    viewerCanReact: true,
    viewerDidAuthor: true,
    viewerCanMinimize: false,
    isMinimized: false,
    minimizedReason: null,
    reactionGroups,
    ...extra,
  };
}

const HEAD_NODE = {
  id: 'PR_7',
  number: 7,
  title: 'Add widgets',
  url: 'https://github.com/acme/widgets/pull/7',
  state: 'OPEN',
  isDraft: false,
  body: 'The **why**',
  bodyHTML: '<p>The <strong>why</strong></p>',
  createdAt: '2026-01-01T09:00:00Z',
  lastEditedAt: '2026-01-01T09:30:00Z',
  authorAssociation: 'OWNER',
  author: { login: 'dev-one', avatarUrl: null },
  viewerCanUpdate: true,
  viewerCanReact: true,
  viewerCanClose: true,
  viewerCanReopen: false,
  viewerCanUpdateBranch: true,
  viewerCanLabel: true,
  viewerCanAssign: false,
  viewerDidAuthor: true,
  mergeStateStatus: 'BEHIND',
  mergeable: 'MERGEABLE',
  reviewDecision: 'REVIEW_REQUIRED',
  totalCommentsCount: 5,
  allCommits: { totalCount: 2 },
  headRefName: 'feature',
  headRefOid: SHA,
  baseRefName: 'main',
  isCrossRepository: false,
  reactionGroups,
  reviewRequests: { nodes: [{ requestedReviewer: { __typename: 'User', login: 'dev-three', avatarUrl: null } }, { requestedReviewer: { __typename: 'Team', name: 'Core', slug: 'core' } }, { requestedReviewer: { __typename: 'User', login: 'dev-two', avatarUrl: null } }] },
  latestReviews: {
    nodes: [
      { state: 'CHANGES_REQUESTED', submittedAt: '2026-01-02T11:00:00Z', author: { login: 'dev-two', avatarUrl: null } },
      { state: 'APPROVED', submittedAt: '2026-01-02T12:00:00Z', author: { login: 'dev-four', avatarUrl: null } },
    ],
  },
  assignees: { nodes: [{ id: 'U_1', login: 'dev-one', avatarUrl: null }] },
  labels: { nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Something is wrong' }] },
  pendingReviews: { nodes: [{ id: 'PRR_pending' }] },
  commits: { nodes: [{ commit: { statusCheckRollup: { state: 'PENDING' } } }] },
};

const TIMELINE = [
  comment('IC_1'),
  comment('IC_2', { viewerDidAuthor: false, viewerCanUpdate: false, viewerCanDelete: false, isMinimized: true, minimizedReason: 'OUTDATED' }),
  {
    __typename: 'PullRequestReview',
    id: 'PRR_1',
    url: 'https://github.com/acme/widgets/pull/7#pullrequestreview-1',
    body: 'Please rename',
    bodyHTML: '<p>Please rename</p>',
    createdAt: '2026-01-02T11:00:00Z',
    lastEditedAt: null,
    authorAssociation: 'MEMBER',
    author: { login: 'dev-two', avatarUrl: null },
    viewerCanUpdate: false,
    viewerCanDelete: false,
    viewerCanReact: true,
    viewerDidAuthor: false,
    reactionGroups: [],
    state: 'CHANGES_REQUESTED',
    submittedAt: '2026-01-02T11:00:00Z',
  },
  {
    __typename: 'PullRequestCommit',
    url: 'https://github.com/acme/widgets/pull/7/commits/abc',
    commit: {
      oid: SHA,
      abbreviatedOid: 'bbbbbbb',
      messageHeadline: 'Rename it',
      committedDate: '2026-01-02T12:00:00Z',
      author: { name: 'Dev One', user: { login: 'dev-one' } },
      statusCheckRollup: { state: 'SUCCESS' },
    },
  },
  { __typename: 'RenamedTitleEvent', createdAt: '2026-01-02T13:00:00Z', actor: { login: 'dev-one' }, previousTitle: 'WIP', currentTitle: 'Add widgets' },
  { __typename: 'BaseRefChangedEvent', createdAt: '2026-01-02T13:01:00Z', actor: { login: 'dev-one' }, previousRefName: 'develop', currentRefName: 'main' },
  { __typename: 'ReviewRequestedEvent', createdAt: '2026-01-02T13:02:00Z', actor: { login: 'dev-one' }, requestedReviewer: { __typename: 'Team', name: 'Core', slug: 'core' } },
  { __typename: 'LabeledEvent', createdAt: '2026-01-02T13:03:00Z', actor: { login: 'dev-one' }, label: { name: 'bug', color: 'd73a4a' } },
  { __typename: 'AssignedEvent', createdAt: '2026-01-02T13:04:00Z', actor: { login: 'dev-one' }, assignee: { login: 'dev-one' } },
  { __typename: 'MergedEvent', createdAt: '2026-01-02T14:00:00Z', actor: null, mergeRefName: 'main', mergeCommit: { abbreviatedOid: 'ccccccc' } },
  { __typename: 'SomethingNewEvent', createdAt: '2026-01-02T15:00:00Z' },
  null,
];

const THREADS = [
  {
    id: 'PRRT_1',
    isResolved: false,
    isOutdated: true,
    path: 'src/widget.js',
    line: null,
    originalLine: 12,
    resolvedBy: null,
    viewerCanResolve: true,
    viewerCanUnresolve: false,
    viewerCanReply: true,
    comments: {
      nodes: [
        { ...comment('PRRC_1'), __typename: undefined, diffHunk: '@@ -10,3 +10,4 @@\n a\n+b', outdated: true, replyTo: null, pullRequestReview: { id: 'PRR_1' } },
        { ...comment('PRRC_2'), __typename: undefined, diffHunk: '@@ -10,3 +10,4 @@\n a\n+b', outdated: true, replyTo: { id: 'PRRC_1' }, pullRequestReview: { id: 'PRR_2' } },
      ],
    },
  },
];

function conversationAnswer({ hasNextPage = true, endCursor = 'cursor-1' } = {}) {
  return pullRequest({
    id: 'PR_7',
    ...HEAD_NODE,
    timelineItems: { filteredCount: 10, pageInfo: { hasNextPage, endCursor }, nodes: TIMELINE },
    reviewThreads: { nodes: THREADS },
  });
}

// --- Conversation ---

test('the conversation comes in one GraphQL read: the pull request, a page of its timeline and its review threads', async () => {
  const calls = setup(() => conversationAnswer());
  const result = await detail.conversation(DIR, { number: 7 });
  assert.equal(result.ok, true);
  assert.deepEqual(calls[0].args, ['api', 'graphql', '--hostname', 'github.com', '--input', '-']);
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', number: 7, after: null, full: true });
  for (const type of detail.TIMELINE_TYPES) assert.ok(calls[0].input.query.includes(type), type);

  assert.deepEqual(result.pr.can, { update: true, react: true, close: true, reopen: false, updateBranch: true, label: true, assign: false });
  assert.equal(result.pr.bodyHtml, '<p>The <strong>why</strong></p>');
  assert.equal(result.pr.editedAt, '2026-01-01T09:30:00Z');
  assert.equal(result.pr.mergeStateStatus, 'BEHIND');
  assert.deepEqual([result.pr.comments, result.pr.commitCount], [5, 2]);
  assert.equal(result.pr.checks, 'PENDING');
  assert.equal(result.pr.pendingReviewId, 'PRR_pending');
  assert.deepEqual(result.pr.reactions, [{ content: 'THUMBS_UP', count: 2, mine: true }]);
  // Who reviewed keeps the latest review's state; asked again counts as asked.
  assert.deepEqual(
    result.pr.reviewers.map((r) => [r.kind, r.login, r.state]),
    [
      ['user', 'dev-two', 'REQUESTED'],
      ['user', 'dev-four', 'APPROVED'],
      ['user', 'dev-three', 'REQUESTED'],
      ['team', 'core', 'REQUESTED'],
    ],
  );
  assert.deepEqual(result.pr.labels, [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Something is wrong' }]);
  assert.deepEqual(result.pr.assignees, [{ id: 'U_1', login: 'dev-one', avatar: null }]);

  const items = result.timeline.items;
  assert.deepEqual(
    items.map((i) => (i.kind === 'event' ? i.type : i.kind)),
    ['comment', 'comment', 'review', 'commit', 'renamed', 'base-changed', 'review-requested', 'labeled', 'assigned', 'merged'],
  );
  assert.deepEqual(items[0].can, { update: true, delete: true, minimize: false, react: true });
  assert.equal(items[0].mine, true);
  assert.equal(items[0].minimized, null);
  assert.equal(items[1].minimized, 'outdated');
  assert.equal(items[2].state, 'CHANGES_REQUESTED');
  assert.deepEqual(items[3], {
    kind: 'commit',
    oid: SHA,
    short: 'bbbbbbb',
    headline: 'Rename it',
    author: 'dev-one',
    createdAt: '2026-01-02T12:00:00Z',
    checks: 'SUCCESS',
    url: 'https://github.com/acme/widgets/pull/7/commits/abc',
  });
  assert.deepEqual([items[4].from, items[4].to], ['WIP', 'Add widgets']);
  assert.deepEqual([items[5].from, items[5].to], ['develop', 'main']);
  assert.equal(items[6].subject, 'Core');
  assert.deepEqual(items[7].label, { name: 'bug', color: 'd73a4a' });
  assert.equal(items[8].subject, 'dev-one');
  assert.deepEqual([items[9].actor, items[9].commit, items[9].to], ['ghost', 'ccccccc', 'main']);
  assert.deepEqual(result.timeline, { items, totalCount: 10, hasNextPage: true, endCursor: 'cursor-1' });

  assert.equal(result.threads.length, 1);
  const [thread] = result.threads;
  assert.deepEqual([thread.id, thread.path, thread.line, thread.resolved, thread.outdated, thread.reviewId], ['PRRT_1', 'src/widget.js', 12, false, true, 'PRR_1']);
  assert.deepEqual(thread.can, { resolve: true, unresolve: false, reply: true });
  assert.match(thread.diffHunk, /^@@ -10,3/);
  assert.deepEqual(
    thread.comments.map((c) => [c.kind, c.id, c.replyTo]),
    [
      ['review-comment', 'PRRC_1', null],
      ['review-comment', 'PRRC_2', 'PRRC_1'],
    ],
  );
});

test('the next page of the timeline comes alone, without the pull request again', async () => {
  const calls = setup(() => pullRequest({ id: 'PR_7', timelineItems: { filteredCount: 10, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [comment('IC_9')] } }));
  const result = await detail.conversation(DIR, { number: 7, after: 'cursor-1' });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', number: 7, after: 'cursor-1', full: false });
  assert.equal(result.pr, undefined);
  assert.equal(result.threads, undefined);
  assert.deepEqual(
    result.timeline.items.map((i) => i.id),
    ['IC_9'],
  );
  assert.equal(result.timeline.hasNextPage, false);
});

test('of the same check in several runs of one commit (a push, a reopen, a re-run), the latest stays', () => {
  const run = (id, runId, { startedAt, bucket, name = 'test' }) => ({ kind: 'run', id, name, group: 'CI', event: 'pull_request', runId, startedAt, bucket });
  const kept = detail.latestChecks([
    run(1, 10, { startedAt: '2026-01-04T10:00:00Z', bucket: 'fail' }),
    run(2, 10, { startedAt: '2026-01-04T10:00:01Z', bucket: 'pass', name: 'lint' }),
    run(3, 11, { startedAt: '2026-01-04T11:00:00Z', bucket: 'pass' }),
    run(4, 11, { startedAt: '2026-01-04T11:00:01Z', bucket: 'pass', name: 'lint' }),
    { ...run(5, 12, { startedAt: '2026-01-04T12:00:00Z', bucket: 'pass' }), event: 'push' },
  ]);
  assert.deepEqual(
    kept.map((c) => c.id),
    [3, 4, 5],
  );
});
