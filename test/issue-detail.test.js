// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/issue-detail.ts: an issue with its timeline, what the sidebar picks from, and the issue templates, through a fake gh.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const detail = require(srcPaths.file('issue-detail'));

const DIR = '/code/widgets';
const GRAPHQL = ['api', 'graphql', '--hostname', 'github.com', '--input', '-'];
const REMOTES = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };

/** gh stand-in: every call is kept as { args, opts, input }, `answer` gives { code, stdout, stderr }. */
function setup(answer, git = REMOTES) {
  const calls = [];
  pr.init({
    git,
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts, input: opts.input ? JSON.parse(opts.input) : null });
      return answer(args, opts, calls.length);
    },
  });
  return calls;
}

const json = (data) => () => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const issueOf = (issue, permission = 'WRITE') => json({ repository: { viewerPermission: permission, issue } });
const gone = { code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' };

const at = '2026-02-03T04:05:06Z';
const reactionGroups = [
  { content: 'HEART', viewerHasReacted: true, reactors: { totalCount: 3 } },
  { content: 'EYES', viewerHasReacted: false, reactors: { totalCount: 0 } },
];

const comment = (id, extra = {}) => ({
  __typename: 'IssueComment',
  id,
  url: `https://github.com/acme/widgets/issues/3#issuecomment-${id}`,
  body: 'Same here',
  bodyHTML: '<p>Same here</p>',
  createdAt: at,
  lastEditedAt: null,
  authorAssociation: 'MEMBER',
  author: { login: 'bob', avatarUrl: 'https://avatars.example/bob' },
  viewerCanUpdate: true,
  viewerCanDelete: false,
  viewerCanReact: true,
  viewerDidAuthor: false,
  viewerCanMinimize: true,
  isMinimized: false,
  minimizedReason: null,
  reactionGroups,
  ...extra,
});

const HEAD = {
  id: 'I_3',
  number: 3,
  title: 'Broken',
  url: 'https://github.com/acme/widgets/issues/3',
  state: 'CLOSED',
  stateReason: 'NOT_PLANNED',
  locked: true,
  activeLockReason: 'TOO_HEATED',
  isPinned: true,
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: '2026-01-02T00:00:00Z',
  lastEditedAt: '2026-01-01T01:00:00Z',
  body: 'The **why**',
  bodyHTML: '<p>The <strong>why</strong></p>',
  authorAssociation: 'OWNER',
  author: { login: 'ann', avatarUrl: 'https://avatars.example/ann' },
  viewerCanUpdate: true,
  viewerCanClose: true,
  viewerCanReopen: false,
  viewerCanReact: true,
  viewerCanLabel: true,
  viewerCanDelete: false,
  viewerDidAuthor: true,
  reactionGroups,
  labels: { nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Broken' }, { id: 'L_2', name: 'odd', color: 'red;}' }, null] },
  assignees: { nodes: [{ id: 'U_1', login: 'bob', name: 'Bob', avatarUrl: 'https://avatars.example/bob' }] },
  milestone: { id: 'M_1', number: 2, title: 'v2', dueOn: '2026-03-01T00:00:00Z', state: 'CLOSED', description: 'Second' },
  comments: { totalCount: 4 },
  participants: { totalCount: 15, nodes: [{ login: 'ann', avatarUrl: 'https://avatars.example/ann' }, { login: 'bob' }, null] },
  timelineItems: { filteredCount: 1, pageInfo: { hasNextPage: true, endCursor: 't1' }, nodes: [comment('IC_1')] },
};

const bobsComment = {
  kind: 'comment',
  id: 'IC_1',
  url: 'https://github.com/acme/widgets/issues/3#issuecomment-IC_1',
  author: 'bob',
  avatar: 'https://avatars.example/bob',
  association: 'MEMBER',
  body: 'Same here',
  bodyHtml: '<p>Same here</p>',
  createdAt: at,
  editedAt: null,
  mine: false,
  can: { update: true, delete: false, minimize: true, react: true },
  minimized: null,
  reactions: [{ content: 'HEART', count: 3, mine: true }],
};

test('an issue is itself and the first page of its timeline, from one gh api graphql call', async () => {
  const calls = setup(issueOf(HEAD));
  const result = await detail.detail(DIR, { number: 3 });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, GRAPHQL);
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', number: 3, after: null, full: true });
  assert.match(calls[0].input.query, /itemTypes: \[ISSUE_COMMENT, RENAMED_TITLE_EVENT, CLOSED_EVENT/);
  assert.deepEqual(result.timeline, { items: [bobsComment], totalCount: 1, hasNextPage: true, endCursor: 't1' });
  assert.deepEqual([result.ok, result.number], [true, 3]);
  assert.deepEqual(result.issue, {
    id: 'I_3',
    number: 3,
    title: 'Broken',
    url: HEAD.url,
    state: 'CLOSED',
    stateReason: 'NOT_PLANNED',
    locked: true,
    lockReason: 'too heated',
    pinned: true,
    createdAt: '2026-01-01T00:00:00Z',
    closedAt: '2026-01-02T00:00:00Z',
    message: {
      kind: 'comment',
      id: 'I_3',
      url: HEAD.url,
      author: 'ann',
      avatar: 'https://avatars.example/ann',
      association: 'OWNER',
      body: 'The **why**',
      bodyHtml: '<p>The <strong>why</strong></p>',
      createdAt: '2026-01-01T00:00:00Z',
      editedAt: '2026-01-01T01:00:00Z',
      mine: true,
      can: { update: true, delete: false, minimize: false, react: true },
      minimized: null,
      reactions: [{ content: 'HEART', count: 3, mine: true }],
    },
    commentCount: 4,
    labels: [
      { id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Broken' },
      { id: 'L_2', name: 'odd', color: '', description: '' },
    ],
    assignees: [{ id: 'U_1', login: 'bob', name: 'Bob', avatar: 'https://avatars.example/bob' }],
    milestone: { id: 'M_1', number: 2, title: 'v2', dueOn: '2026-03-01T00:00:00Z', state: 'CLOSED' },
    participants: {
      totalCount: 15,
      items: [
        { login: 'ann', avatar: 'https://avatars.example/ann' },
        { login: 'bob', avatar: null },
      ],
    },
    can: { update: true, close: true, reopen: false, react: true, label: true, delete: false, write: true },
  });
});

test('a number as text is taken, and what is not an issue number is refused before gh runs', async () => {
  const calls = setup(issueOf(HEAD));
  await detail.detail(DIR, { number: '3' });
  assert.equal(calls[0].input.variables.number, 3);
  for (const number of [undefined, null, 0, -1, 1.5, 'x', 1e9, {}]) {
    assert.deepEqual(await detail.detail(DIR, { number }), { error: 'Not an issue number', code: 'bad-request' }, String(number));
  }
  assert.deepEqual(await detail.detail(DIR), { error: 'Not an issue number', code: 'bad-request' });
  for (const after of ['', 7, 'x'.repeat(501), {}]) {
    assert.deepEqual(await detail.detail(DIR, { number: 3, after }), { error: 'Not a page cursor', code: 'bad-request' }, String(after));
  }
  assert.equal(calls.length, 1);
});

test('with a cursor only the next page of the timeline comes, and the issue is not asked for', async () => {
  const calls = setup(issueOf({ id: 'I_3', timelineItems: { filteredCount: 9, pageInfo: { hasNextPage: false, endCursor: 't2' }, nodes: [comment('IC_2'), null] } }));
  const result = await detail.detail(DIR, { number: 3, after: 't1', remote: 'origin' });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', number: 3, after: 't1', full: false });
  assert.deepEqual(Object.keys(result).sort(), ['number', 'ok', 'timeline']);
  assert.deepEqual([result.timeline.items.map((item) => item.id), result.timeline.totalCount, result.timeline.hasNextPage, result.timeline.endCursor], [['IC_2'], 9, false, 't2']);
});

test('an issue GitHub does not know, or that is not there, is not-found', async () => {
  setup(issueOf(null));
  assert.equal((await detail.detail(DIR, { number: 99 })).code, 'not-found');
  setup(json({ repository: {} }));
  assert.equal((await detail.detail(DIR, { number: 99 })).code, 'not-found');
  setup(issueOf('text'));
  assert.equal((await detail.detail(DIR, { number: 99 })).code, 'not-found');
});

test("a number GitHub has no issue for, said in GitHub's own words, is not-found too, with the remotes", async () => {
  setup(() => ({ code: 1, stdout: JSON.stringify({ data: { repository: { issue: null } }, errors: [{ message: 'Could not resolve to an Issue with the number of 99.' }] }), stderr: '' }));
  const result = await detail.detail(DIR, { number: 99 });
  assert.deepEqual([result.code, result.remote], ['not-found', 'origin']);
  assert.match(result.error, /does not know this issue/);
});

test('a missing remote or a failing gh is told, the failing one with the remotes', async () => {
  const calls = setup(issueOf(HEAD), { remoteList: async () => [], configListIncludes: async () => [] });
  assert.equal((await detail.detail(DIR, { number: 3 })).code, 'no-github-remote');
  assert.deepEqual(calls, []);
  setup(() => gone);
  const failed = await detail.detail(DIR, { number: 3 });
  assert.equal(failed.code, 'gh-failed');
  assert.match(failed.error, /502/);
  assert.equal(failed.remote, 'origin');
  assert.deepEqual(failed.remotes, [{ name: 'origin', host: 'github.com', slug: 'acme/widgets' }]);
});

test('what the account may do with an issue follows its permission on the repository', async () => {
  for (const [permission, write] of [
    ['ADMIN', true],
    ['MAINTAIN', true],
    ['WRITE', true],
    ['TRIAGE', false],
    ['READ', false],
    [null, false],
  ]) {
    setup(issueOf({ ...HEAD, viewerCanUpdate: false }, permission));
    const { issue } = await detail.detail(DIR, { number: 3 });
    assert.deepEqual([issue.can.write, issue.can.update], [write, false], String(permission));
  }
  setup(json({ repository: { issue: HEAD } }));
  assert.equal((await detail.detail(DIR, { number: 3 })).issue.can.write, false);
});

test('an issue with little on it has empty values, no lock reason and the milestone open', async () => {
  setup(issueOf({ id: 'I_4', number: 4, milestone: { title: 'later' }, timelineItems: {} }));
  const { issue, timeline } = await detail.detail(DIR, { number: 4 });
  assert.deepEqual(timeline, { items: [], totalCount: 0, hasNextPage: false, endCursor: null });
  assert.deepEqual(issue.milestone, { id: '', number: 0, title: 'later', dueOn: null, state: 'OPEN' });
  assert.deepEqual([issue.state, issue.stateReason, issue.locked, issue.lockReason, issue.pinned, issue.createdAt, issue.closedAt], ['OPEN', null, false, null, false, null, null]);
  assert.deepEqual([issue.labels, issue.assignees, issue.participants, issue.commentCount], [[], [], { totalCount: 0, items: [] }, 0]);
  assert.deepEqual([issue.message.author, issue.message.body, issue.message.association], ['ghost', '', 'NONE']);
  setup(issueOf({ id: 'I_5', state: 'MERGED', activeLockReason: '', milestone: { number: 3, title: '' }, timelineItems: null }));
  const other = (await detail.detail(DIR, { number: 5 })).issue;
  assert.deepEqual([other.state, other.lockReason, other.milestone], ['OPEN', null, null]);
});

const event = (type, actor, extra = {}) => ({ kind: 'event', type, actor, createdAt: at, ...extra });
const node = (__typename, extra = {}) => ({ __typename, createdAt: at, actor: { login: 'ann' }, ...extra });
const source = (__typename, number) => ({ __typename, number, title: 'Linked', url: `https://github.com/acme/other/${number}`, repository: { nameWithOwner: 'acme/other' } });

const TIMELINE = [
  [comment('IC_9'), { ...bobsComment, id: 'IC_9', url: 'https://github.com/acme/widgets/issues/3#issuecomment-IC_9' }],
  [node('ClosedEvent', { stateReason: 'COMPLETED' }), event('closed', 'ann', { message: 'completed' })],
  [node('ClosedEvent', { stateReason: 'NOT_PLANNED' }), event('closed', 'ann', { message: 'not-planned' })],
  [node('ClosedEvent', { stateReason: 'DUPLICATE' }), event('closed', 'ann', { message: 'duplicate' })],
  [node('ClosedEvent', { stateReason: 'REOPENED' }), event('closed', 'ann', { message: 'completed' })],
  [node('ClosedEvent', { actor: null }), event('closed', 'ghost', { message: 'completed' })],
  [node('MilestonedEvent', { milestoneTitle: 'v2' }), event('milestoned', 'ann', { subject: 'v2' })],
  [node('DemilestonedEvent', { milestoneTitle: 'v1' }), event('demilestoned', 'ann', { subject: 'v1' })],
  [node('DemilestonedEvent'), event('demilestoned', 'ann', { subject: '' })],
  [node('LockedEvent', { lockReason: 'OFF_TOPIC' }), event('locked', 'ann', { message: 'off topic' })],
  [node('LockedEvent', { lockReason: null }), event('locked', 'ann', { message: '' })],
  [node('UnlockedEvent'), event('unlocked', 'ann')],
  [node('PinnedEvent'), event('pinned', 'ann')],
  [node('UnpinnedEvent', { createdAt: null }), { kind: 'event', type: 'unpinned', actor: 'ann', createdAt: null }],
  [node('CrossReferencedEvent', { willCloseTarget: true, source: source('PullRequest', 8) }), event('referenced', 'ann', { subject: 'acme/other#8', to: 'Linked', from: 'pull request', message: 'https://github.com/acme/other/8', willClose: true })],
  [node('CrossReferencedEvent', { source: source('Issue', 9) }), event('referenced', 'ann', { subject: 'acme/other#9', to: 'Linked', from: 'issue', message: 'https://github.com/acme/other/9', willClose: false })],
  [node('CrossReferencedEvent'), event('referenced', 'ann', { subject: '#0', to: '', from: 'issue', message: '', willClose: false })],
  // The events a pull request has too are shaped by the Pull Requests' own reader.
  [node('RenamedTitleEvent', { previousTitle: 'Old', currentTitle: 'New' }), event('renamed', 'ann', { from: 'Old', to: 'New' })],
  [node('ReopenedEvent'), event('reopened', 'ann')],
  [node('LabeledEvent', { label: { name: 'bug', color: 'd73a4a' } }), event('labeled', 'ann', { label: { name: 'bug', color: 'd73a4a' } })],
  [node('AssignedEvent', { assignee: { login: 'bob' } }), event('assigned', 'ann', { subject: 'bob' })],
];

test('every kind of item of the timeline comes in the shape of the view, those only an issue has included', async () => {
  const unknown = [null, 'x', {}, node('SomethingNew')];
  setup(issueOf({ id: 'I_3', timelineItems: { filteredCount: 20, nodes: [...unknown, ...TIMELINE.map(([given]) => given), ...unknown] } }));
  const { timeline } = await detail.detail(DIR, { number: 3, after: 't0' });
  assert.deepEqual(
    timeline.items,
    TIMELINE.map(([, shaped]) => shaped),
  );
  assert.equal(timeline.totalCount, 20);
});

test('timelineItem shapes one item and gives null for what the view does not show', () => {
  assert.deepEqual(detail.timelineItem(node('PinnedEvent')), event('pinned', 'ann'));
  assert.deepEqual(detail.timelineItem(comment('IC_1')), bobsComment);
  assert.equal(detail.timelineItem(node('SomethingNew')), null);
  assert.equal(detail.timelineItem({}), null);
  assert.equal(detail.timelineItem({ __typename: 'ClosedEvent', actor: { login: '' }, stateReason: 'DUPLICATE' }).actor, 'ghost');
  assert.equal(detail.timelineItem({ __typename: 'ClosedEvent' }).createdAt, null);
  // What a pull request has too is the Pull Requests' reader's.
  assert.equal(detail.timelineItem(node('MergedEvent')).type, 'merged');
});

const LABELS = { totalCount: 2, nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Broken' }, null, { id: 'L_2', name: 'ux', color: null, description: null }] };
const USERS = { totalCount: 1, nodes: [{ id: 'U_1', login: 'bob', name: null, avatarUrl: 'https://avatars.example/bob' }] };
const MILESTONES = { totalCount: 3, nodes: [{ id: 'M_1', number: 1, title: 'v1', dueOn: '2026-03-01T00:00:00Z', description: 'First' }, null, { id: 'M_2', number: 2, title: 'v2' }, {}] };

test("labels and people are the Pull Requests' own candidates", async () => {
  const calls = setup(json({ repository: { labels: LABELS, assignableUsers: USERS } }));
  assert.deepEqual(await detail.candidates(DIR, { kind: 'labels', query: 'b' }), {
    ok: true,
    kind: 'labels',
    totalCount: 2,
    items: [
      { id: 'L_1', name: 'bug', color: 'd73a4a', description: 'Broken' },
      { id: 'L_2', name: 'ux', color: '', description: '' },
    ],
  });
  assert.deepEqual(await detail.candidates(DIR, { kind: 'users' }), {
    ok: true,
    kind: 'users',
    totalCount: 1,
    items: [{ id: 'U_1', login: 'bob', name: '', avatar: 'https://avatars.example/bob' }],
  });
  assert.deepEqual(
    calls.map((call) => call.input.variables),
    [
      { owner: 'acme', repo: 'widgets', query: 'b' },
      { owner: 'acme', repo: 'widgets', query: null },
    ],
  );
  assert.match(calls[0].input.query, /labels\(first: 100/);
  assert.match(calls[1].input.query, /assignableUsers\(first: 100/);
  assert.equal((await detail.candidates(DIR, { kind: 'labels', query: 'x'.repeat(201) })).code, 'bad-request');
  assert.equal(calls.length, 2);
});

test('milestones are the open ones, by due date, for a search', async () => {
  const calls = setup(json({ repository: { milestones: MILESTONES } }));
  assert.deepEqual(await detail.candidates(DIR, { kind: 'milestones', query: 'v', remote: 'origin' }), {
    ok: true,
    kind: 'milestones',
    totalCount: 3,
    items: [
      { id: 'M_1', number: 1, title: 'v1', dueOn: '2026-03-01T00:00:00Z', description: 'First' },
      { id: 'M_2', number: 2, title: 'v2', dueOn: null, description: '' },
      { id: '', number: 0, title: '', dueOn: null, description: '' },
    ],
  });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', query: 'v' });
  assert.match(calls[0].input.query, /milestones\(first: 100, states: \[OPEN]/);
  assert.deepEqual(calls[0].args, GRAPHQL);
  for (const query of [undefined, null, '']) {
    await detail.candidates(DIR, { kind: 'milestones', query });
    assert.equal(calls.at(-1).input.variables.query, null, String(query));
  }
  await detail.candidates(DIR, { kind: 'milestones', query: 'x'.repeat(200) });
  assert.equal(calls.length, 5);
});

test('milestones that are not there are an empty list, and a failing read says why', async () => {
  setup(json({ repository: {} }));
  assert.deepEqual(await detail.candidates(DIR, { kind: 'milestones' }), { ok: true, kind: 'milestones', items: [], totalCount: 0 });
  setup(() => gone);
  const failed = await detail.candidates(DIR, { kind: 'milestones' });
  assert.equal(failed.code, 'gh-failed');
  assert.equal(failed.remote, 'origin');
});

test('a kind that is not offered, or a search that is too long or not text, is refused before gh runs', async () => {
  const calls = setup(json({ repository: { milestones: MILESTONES } }));
  for (const kind of ['branches', '', undefined, null, 5]) {
    assert.deepEqual(await detail.candidates(DIR, { kind }), { error: 'Only labels, users and milestones are offered', code: 'bad-request' }, String(kind));
  }
  assert.deepEqual(await detail.candidates(DIR), { error: 'Only labels, users and milestones are offered', code: 'bad-request' });
  for (const query of ['x'.repeat(201), 5, {}]) {
    assert.deepEqual(await detail.candidates(DIR, { kind: 'milestones', query }), { error: 'Not a search', code: 'bad-request' }, String(query));
  }
  assert.deepEqual(calls, []);
});

const TEMPLATES = [{ name: 'Bug report', title: '[Bug] ', about: 'Something broke', body: '**What happened**', filename: 'bug.md' }, { name: '', title: '', about: null, body: undefined, filename: 'feature.yml' }, null, {}];

test('the issue templates come with the id a new issue is made in, the name falling back to the file', async () => {
  const calls = setup(json({ repository: { id: 'R_1', hasIssuesEnabled: true, issueTemplates: TEMPLATES } }));
  assert.deepEqual(await detail.templates(DIR), {
    ok: true,
    repoId: 'R_1',
    templates: [
      { name: 'Bug report', title: '[Bug] ', about: 'Something broke', body: '**What happened**' },
      { name: 'feature.yml', title: '', about: '', body: '' },
      { name: '', title: '', about: '', body: '' },
    ],
  });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets' });
  assert.deepEqual(calls[0].args, GRAPHQL);
  await detail.templates(DIR, { remote: 'origin' });
  setup(json({ repository: { id: 'R_1' } }));
  assert.deepEqual(await detail.templates(DIR), { ok: true, repoId: 'R_1', templates: [] });
});

test('templates of a repository with issues off, no remote or a failing gh say so', async () => {
  setup(json({ repository: { id: 'R_1', hasIssuesEnabled: false, issueTemplates: TEMPLATES } }));
  assert.deepEqual(await detail.templates(DIR), { error: 'Issues are turned off for this repository on GitHub.', code: 'issues-off' });
  setup(json({ repository: {} }), { remoteList: async () => [], configListIncludes: async () => [] });
  assert.equal((await detail.templates(DIR)).code, 'no-github-remote');
  setup(() => gone);
  assert.equal((await detail.templates(DIR)).code, 'gh-failed');
});
