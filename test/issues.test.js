// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/issues.ts: a page of a repository's issues for a GitHub search query, through a fake gh.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const issues = require(srcPaths.file('issues'));

const DIR = '/code/widgets';
const GRAPHQL = ['api', 'graphql', '--hostname', 'github.com', '--input', '-'];
const remotes = { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] };

/** gh stand-in: every call is kept as { args, opts, input }, `answer` gives { code, stdout, stderr }. */
function setup(answer, git = remotes) {
  const calls = [];
  pr.init({
    git,
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts, input: opts.input ? JSON.parse(opts.input) : null });
      return answer();
    },
  });
  return calls;
}

const answerWith = (data) => () => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const page = (extra = {}) =>
  answerWith({
    repository: { id: 'R_1', nameWithOwner: 'acme/widgets', hasIssuesEnabled: true },
    list: { issueCount: 41, pageInfo: { hasNextPage: true, endCursor: 'c1' }, nodes: [] },
    open: { issueCount: 30 },
    closed: { issueCount: 11 },
    ...extra,
  });

const FULL = {
  id: 'I_3',
  number: 3,
  title: 'Broken',
  url: 'https://github.com/acme/widgets/issues/3',
  state: 'CLOSED',
  stateReason: 'NOT_PLANNED',
  createdAt: '2026-01-01T00:00:00Z',
  closedAt: '2026-01-02T00:00:00Z',
  updatedAt: '2026-01-03T00:00:00Z',
  isPinned: true,
  author: { login: 'ann', avatarUrl: 'https://avatars.example/ann' },
  comments: { totalCount: 2 },
  labels: { nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a' }, { id: 'L_2', name: 'odd', color: 'red;}' }, null, {}] },
  assignees: { nodes: [{ login: 'bob', avatarUrl: 'https://avatars.example/bob' }, { login: 'cy' }, null] },
  milestone: { number: 5, title: 'v2' },
};

test('PAGE_SIZE is the page the request asks for', () => {
  assert.equal(issues.PAGE_SIZE, 30);
});

test('a page of issues is one gh api graphql call, with the three searches scoped to the repository', async () => {
  const calls = setup(page());
  const result = await issues.list(DIR, { query: 'is:open label:bug', after: 'c0' });
  assert.equal(calls.length, 1);
  assert.deepEqual(calls[0].args, GRAPHQL);
  assert.match(calls[0].input.query, /^query\(/);
  assert.deepEqual(calls[0].input.variables, {
    owner: 'acme',
    repo: 'widgets',
    first: issues.PAGE_SIZE,
    after: 'c0',
    q: 'repo:acme/widgets is:issue is:open label:bug',
    openQ: 'repo:acme/widgets is:issue is:open label:bug',
    closedQ: 'repo:acme/widgets is:issue is:closed label:bug',
  });
  assert.deepEqual([result.ok, result.query, result.repoId, result.nameWithOwner, result.totalCount, result.openCount, result.closedCount, result.hasNextPage, result.endCursor, result.remote], [true, 'is:open label:bug', 'R_1', 'acme/widgets', 41, 30, 11, true, 'c1', 'origin']);
  assert.deepEqual(result.remotes, [{ name: 'origin', host: 'github.com', slug: 'acme/widgets' }]);
});

test('with no query the default is open issues, from the first page', async () => {
  const calls = setup(page());
  const result = await issues.list(DIR);
  assert.equal(result.query, 'is:open');
  assert.deepEqual([calls[0].input.variables.after, calls[0].input.variables.q, calls[0].input.variables.openQ, calls[0].input.variables.closedQ], [null, 'repo:acme/widgets is:issue is:open', 'repo:acme/widgets is:issue is:open', 'repo:acme/widgets is:issue is:closed']);
  await issues.list(DIR, { query: '', after: null });
  assert.equal(calls[1].input.variables.q, 'repo:acme/widgets is:issue');
  assert.equal(calls[1].input.variables.after, null);
});

test("a query that names another repository, or pull requests, stays in this repository's issues", async () => {
  const calls = setup(page());
  await issues.list(DIR, { query: 'repo:evil/other is:pr org:evil type:pr label:"good first issue" sort:updated-desc' });
  assert.deepEqual(
    [calls[0].input.variables.q, calls[0].input.variables.openQ, calls[0].input.variables.closedQ],
    ['repo:acme/widgets is:issue label:"good first issue" sort:updated-desc', 'repo:acme/widgets is:issue is:open label:"good first issue" sort:updated-desc', 'repo:acme/widgets is:issue is:closed label:"good first issue" sort:updated-desc'],
  );
  assert.equal(calls[0].input.variables.owner, 'acme');
});

test('the remote that is asked for is the one that is searched', async () => {
  const two = {
    remoteList: async () => [
      { name: 'origin', url: 'git@github.com:acme/widgets.git' },
      { name: 'fork', url: 'https://github.com/dev/widgets.git' },
    ],
    configListIncludes: async () => [],
  };
  const calls = setup(page(), two);
  const result = await issues.list(DIR, { remote: 'fork' });
  assert.deepEqual([calls[0].input.variables.owner, calls[0].input.variables.q, result.remote], ['dev', 'repo:dev/widgets is:issue is:open', 'fork']);
});

test('rows are what the view draws: labels without a bad colour, the author, the assignees and the milestone', async () => {
  setup(page({ list: { issueCount: 2, pageInfo: { hasNextPage: false, endCursor: null }, nodes: [FULL, null, { number: 4 }, {}] } }));
  const result = await issues.list(DIR);
  assert.equal(result.items.length, 3);
  assert.deepEqual(result.items[0], {
    id: 'I_3',
    number: 3,
    title: 'Broken',
    url: FULL.url,
    state: 'CLOSED',
    stateReason: 'NOT_PLANNED',
    createdAt: '2026-01-01T00:00:00Z',
    closedAt: '2026-01-02T00:00:00Z',
    updatedAt: '2026-01-03T00:00:00Z',
    pinned: true,
    author: 'ann',
    authorAvatar: 'https://avatars.example/ann',
    comments: 2,
    labels: [
      { id: 'L_1', name: 'bug', color: 'd73a4a' },
      { id: 'L_2', name: 'odd', color: '' },
      { id: '', name: '', color: '' },
    ],
    assignees: [
      { login: 'bob', avatar: 'https://avatars.example/bob' },
      { login: 'cy', avatar: null },
    ],
    milestone: { number: 5, title: 'v2' },
  });
  assert.deepEqual(result.items[1], {
    id: '',
    number: 4,
    title: '',
    url: '',
    state: 'OPEN',
    stateReason: null,
    createdAt: null,
    closedAt: null,
    updatedAt: null,
    pinned: false,
    author: 'ghost',
    authorAvatar: null,
    comments: 0,
    labels: [],
    assignees: [],
    milestone: null,
  });
  assert.equal(result.items[2].number, 0);
  assert.deepEqual([result.hasNextPage, result.endCursor], [false, null]);
});

test('a milestone without a title is no milestone, and a state that is not CLOSED is open', async () => {
  setup(
    page({
      list: {
        nodes: [
          { number: 1, state: 'MERGED', milestone: { number: 9, title: '' } },
          { number: 2, state: 'OPEN', milestone: { title: 'later' } },
        ],
      },
    }),
  );
  const { items } = await issues.list(DIR);
  assert.deepEqual(
    items.map((item) => [item.state, item.milestone]),
    [
      ['OPEN', null],
      ['OPEN', { number: 0, title: 'later' }],
    ],
  );
});

test('an answer without the searches is an empty page', async () => {
  setup(answerWith({ repository: { hasIssuesEnabled: true } }));
  const result = await issues.list(DIR);
  assert.deepEqual([result.ok, result.repoId, result.nameWithOwner, result.items, result.totalCount, result.openCount, result.closedCount, result.hasNextPage, result.endCursor], [true, '', '', [], 0, 0, 0, false, null]);
});

test('a query or a cursor GitHub cannot take is refused before gh runs', async () => {
  const calls = setup(page());
  for (const options of [{ query: 7 }, { query: null }, { query: 'a\nb' }, { query: 'x'.repeat(301) }]) {
    const refused = await issues.list(DIR, options);
    assert.deepEqual(refused, { error: 'Not a search GitHub can take', code: 'bad-request' }, JSON.stringify(options));
  }
  for (const after of ['', 7, 'x'.repeat(501), {}, ['c']]) {
    assert.deepEqual(await issues.list(DIR, { after }), { error: 'Not a page cursor', code: 'bad-request' }, String(after));
  }
  assert.deepEqual(calls, []);
});

test('a folder with no GitHub remote says so, and git failing says why', async () => {
  const calls = setup(page(), { remoteList: async () => [{ name: 'origin', url: 'https://gitlab.com/acme/widgets.git' }], configListIncludes: async () => [] });
  assert.equal((await issues.list(DIR)).code, 'no-github-remote');
  setup(page(), {
    remoteList: async () => {
      throw new Error('not a git repository');
    },
    configListIncludes: async () => [],
  });
  assert.deepEqual(await issues.list(DIR), { error: 'not a git repository', code: 'git-failed' });
  assert.deepEqual(calls, []);
});

test('a failing gh gives its words with the remotes, so the view can still show them', async () => {
  setup(() => ({ code: 1, stdout: '', stderr: 'HTTP 502: Bad Gateway' }));
  const failed = await issues.list(DIR);
  assert.equal(failed.code, 'gh-failed');
  assert.match(failed.error, /502/);
  assert.equal(failed.remote, 'origin');
  assert.equal(failed.remotes.length, 1);
  setup(() => ({ code: 4, stdout: '', stderr: 'gh auth login' }));
  const signedOut = await issues.list(DIR);
  assert.equal(signedOut.code, 'gh-auth');
  assert.equal(signedOut.remote, 'origin');
  setup(answerWith(null));
  assert.equal((await issues.list(DIR)).code, 'gh-failed');
  setup(() => ({ code: 0, stderr: '', stdout: JSON.stringify({ errors: [{ message: 'Something went wrong' }], data: null }) }));
  assert.match((await issues.list(DIR)).error, /Something went wrong/);
});

test('a repository with issues turned off answers issues-off, with its remotes', async () => {
  setup(page({ repository: { id: 'R_1', nameWithOwner: 'acme/widgets', hasIssuesEnabled: false } }));
  const off = await issues.list(DIR);
  assert.deepEqual([off.error, off.code, off.remote], ['Issues are turned off for this repository on GitHub.', 'issues-off', 'origin']);
  assert.equal(off.items, undefined);
});
