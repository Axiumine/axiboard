// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/merge-requests.ts, merge-request-filters.ts, merge-request-shapes.ts and mr-target.ts: the list of merge
// requests with its filters and counts, and the shapes of what GitLab answers (fake glab, answers shaped on GitLab's REST).
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const { rig, ok, refused } = require('../testing/gitlab-mr-rig');

const filters = require(srcPaths.file('src/main/gitlab/merge-request-filters'));
const shapes = require(srcPaths.file('src/main/gitlab/merge-request-shapes'));
const mrs = require(srcPaths.file('src/main/gitlab/merge-requests'));
const target = require(srcPaths.file('src/main/gitlab/mr-target'));

let current = null;
afterEach(() => {
  current?.stop();
  current = null;
});
const setup = (routes, options) => {
  current = rig(routes, options);
  return current;
};

const ann = { id: 7, username: 'ann', name: 'Ann Lee', avatar_url: '/uploads/-/system/user/avatar/7/a.png', web_url: 'https://gitlab.com/ann' };
const bob = { id: 8, username: 'bob', name: 'Bob Ray', avatar_url: 'https://gitlab.com/b.png' };

const mr = (extra = {}) => ({
  id: 901,
  iid: 12,
  title: 'Add widgets',
  description: 'text',
  state: 'opened',
  draft: false,
  work_in_progress: false,
  created_at: '2026-12-01T10:00:00.000Z',
  updated_at: '2026-12-02T10:00:00.000Z',
  merged_at: null,
  closed_at: null,
  target_branch: 'main',
  source_branch: 'feat/widgets',
  user_notes_count: 3,
  upvotes: 1,
  author: ann,
  assignees: [ann],
  reviewers: [bob],
  labels: [{ id: 1, name: 'bug', color: '#D9534F', description: 'Broken' }, 'plain'],
  milestone: { id: 4, iid: 2, title: '1.0', state: 'active', due_date: '2027-01-01' },
  detailed_merge_status: 'mergeable',
  has_conflicts: false,
  sha: 'a'.repeat(40),
  web_url: 'https://gitlab.com/acme/widgets/-/merge_requests/12',
  references: { full: 'acme/widgets!12' },
  ...extra,
});

test('the filters are checked, and make a query string with every value encoded', () => {
  assert.deepEqual(filters.readFilters(undefined), {});
  assert.deepEqual(filters.readFilters({ remote: 'origin', state: '', labels: [], author: null }), {}, 'empty values and fields that are not filters are left out');
  const all = { state: 'merged', page: 2, author: 'ann', assignee: 'None', reviewer: 'bob', labels: ['bug', 'a b'], milestone: '1.0', draft: 'no', target: 'main', search: "it's (a) test*!", sort: 'updated-asc' };
  assert.deepEqual(filters.readFilters(all), all);
  const query = filters.queryOf(all, { state: 'merged', page: 2, perPage: 30 });
  assert.equal(query, '?scope=all&state=merged&order_by=updated_at&sort=asc&per_page=30&page=2&with_labels_details=true&author_username=ann&assignee_id=None&reviewer_username=bob&labels=bug,a%20b&milestone=1.0&wip=no&target_branch=main&search=it%27s%20%28a%29%20test%2A%21&in=title%2Cdescription');
  assert.equal(filters.queryOf({}, { state: 'opened', page: 1, perPage: 1 }), '?scope=all&state=opened&order_by=created_at&sort=desc&per_page=1&page=1&with_labels_details=true');
  assert.match(filters.queryOf({ assignee: 'ann', reviewer: 'Any' }, { state: 'all', page: 1, perPage: 5 }), /assignee_username=ann&reviewer_id=Any/);
});

test("a filter that is not one of the view's is refused by name", () => {
  const bad = { state: 'locked', page: 0, author: 'a b', assignee: 'x/y', reviewer: '', labels: ['a,b'], milestone: 'x'.repeat(256), draft: 'maybe', target: '-x', search: 'a\nb', sort: 'rand' };
  for (const [key, value] of Object.entries(bad)) {
    if (key === 'reviewer') continue;
    assert.deepEqual(filters.readFilters({ [key]: value }), { error: `Not a valid ${key}`, code: 'bad-request' }, key);
  }
  assert.equal(filters.readFilters({ labels: Array.from({ length: 21 }, (_, i) => `l${i}`) }).error, 'Not a valid labels');
  assert.equal(filters.readFilters({ labels: [5] }).error, 'Not a valid labels');
  assert.equal(filters.isPlain('a\u007fb', 10), false);
  assert.equal(filters.readFilters({ page: 3.5 }).error, 'Not a valid page');
});

test('what GitLab says blocks a merge is put in words, from the detailed status or the old one', () => {
  assert.deepEqual(shapes.mergeabilityOf({ detailed_merge_status: 'ci_must_pass' }), { code: 'ci_must_pass', text: 'The pipeline must succeed', tone: 'blocked' });
  assert.equal(shapes.mergeabilityOf({ detailed_merge_status: 'mergeable' }).tone, 'ok');
  assert.equal(shapes.mergeabilityOf({ detailed_merge_status: 'checking' }).tone, 'wait');
  assert.deepEqual(shapes.mergeabilityOf({ detailed_merge_status: 'commits_status' }), { code: 'commits_status', text: 'The source branch has no new commits to merge', tone: 'blocked' }, 'what GitLab 19 says of a branch already merged');
  assert.equal(shapes.mergeabilityOf({ detailed_merge_status: 'not_open' }).tone, 'none');
  assert.deepEqual(shapes.mergeabilityOf({ merge_status: 'cannot_be_merged' }), { code: 'conflict', text: 'It has conflicts', tone: 'blocked' });
  assert.deepEqual(shapes.mergeabilityOf({ detailed_merge_status: 'brand_new_reason' }), { code: 'brand_new_reason', text: 'brand new reason', tone: 'none' });
  assert.deepEqual(shapes.mergeabilityOf({}), { code: '', text: '', tone: 'none' });
});

test('a row has what the list draws: people with absolute avatars, labels with colours, the draft mark, the pipeline', () => {
  const row = shapes.rowOf(mr({ draft: true, head_pipeline: { id: 5, status: 'running', web_url: 'https://gitlab.com/p/5' } }), 'https://gitlab.com');
  assert.equal(row.iid, 12);
  assert.equal(row.draft, true);
  assert.equal(row.ref, 'acme/widgets!12');
  assert.deepEqual(row.author, { id: 7, username: 'ann', name: 'Ann Lee', avatar: 'https://gitlab.com/uploads/-/system/user/avatar/7/a.png' });
  assert.equal(row.reviewers[0].avatar, 'https://gitlab.com/b.png');
  assert.deepEqual(row.labels, [
    { name: 'bug', color: 'D9534F', description: 'Broken' },
    { name: 'plain', color: '', description: '' },
  ]);
  assert.deepEqual(row.milestone, { id: 4, iid: 2, title: '1.0', state: 'active', dueDate: '2027-01-01' });
  assert.deepEqual(row.pipeline, { id: 5, status: 'running', url: 'https://gitlab.com/p/5' });
  assert.equal(row.mergeability.tone, 'ok');
  assert.equal(shapes.rowOf({ iid: 3, work_in_progress: true, pipeline: { id: 1, status: 'failed' } }, 'https://x').draft, true);
  const bare = shapes.rowOf({}, 'https://x');
  assert.deepEqual([bare.state, bare.ref, bare.author.username, bare.milestone, bare.pipeline], ['opened', '!0', '', null, null]);
  assert.equal(shapes.absolute('//cdn.example.com/a.png', 'https://x'), '//cdn.example.com/a.png');
  assert.equal(shapes.absolute(5, 'https://x'), null);
  assert.deepEqual(shapes.labelsOf('nope'), []);
  assert.deepEqual(shapes.labelsOf([{ color: '#fff' }, '']), []);
  assert.equal(shapes.baseOf('git.example.com:8443'), 'https://git.example.com:8443');
});

const listRoutes = (extra = []) => [
  ...extra,
  [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*per_page=30/, ok([mr(), mr({ iid: 13, id: 902, draft: true })], { 'X-Next-Page': '2', 'X-Total': '42' })],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*state=opened.*per_page=1&/, ok([], { 'X-Total': '7' })],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*state=merged.*per_page=1&/, ok([], { 'X-Total': '30' })],
  [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*state=closed.*per_page=1&/, ok([], { 'X-Total': '5' })],
  [/^POST graphql/, ok(undefined)],
];

test('a page of the list comes with the counts of the three states, the next page and the pipelines GraphQL knows', async () => {
  const gql = ({ input }) => {
    assert.deepEqual(input.variables, { path: 'acme/widgets', iids: ['12', '13'] });
    return {
      stdout: JSON.stringify({
        data: {
          project: {
            mergeRequests: {
              nodes: [
                { iid: '12', approved: true, approvalsLeft: 0, approvedBy: { nodes: [{ username: 'bob' }] }, headPipeline: { status: 'SUCCESS' } },
                { iid: '13', approved: false, approvalsLeft: null, headPipeline: null },
                { iid: '99', approved: true },
              ],
            },
          },
        },
      }),
      stderr: '',
      code: 0,
    };
  };
  const { calls } = setup(listRoutes([[/^POST graphql/, gql]]));
  const answer = await mrs.list('/code/w', { remote: null, state: 'opened', author: 'ann' });
  assert.equal(answer.ok, true);
  assert.deepEqual([answer.state, answer.page, answer.nextPage, answer.total, answer.decorated], ['opened', 1, 2, 42, true]);
  assert.deepEqual(answer.counts, { opened: 7, merged: 30, closed: 5, all: 42 });
  assert.deepEqual([answer.remote, answer.host, answer.fullPath, answer.remotes], ['origin', 'gitlab.com', 'acme/widgets', [{ name: 'origin', slug: 'acme/widgets' }]]);
  assert.deepEqual(
    answer.items.map((item) => [item.iid, item.draft, item.pipeline?.status ?? null, item.approval]),
    [
      [12, false, 'success', { approved: true, left: 0 }],
      [13, true, null, null],
    ],
  );
  const lists = calls.filter((call) => call.endpoint.includes('merge_requests?'));
  assert.equal(lists.length, 4);
  assert.match(lists[0].endpoint, /author_username=ann/);
  assert.equal(calls.filter((call) => call.endpoint === 'graphql').length, 1);
});

test('a merge request is approved only when somebody approved it: where no approval is required GitLab says so of every one', async () => {
  const nodes = [
    { iid: '12', approved: true, approvalsLeft: 0, approvedBy: { nodes: [] } },
    { iid: '13', approved: false, approvalsLeft: 2, approvedBy: { nodes: [{ username: 'bob' }] } },
  ];
  const { calls } = setup(listRoutes([[/^POST graphql/, { stdout: JSON.stringify({ data: { project: { mergeRequests: { nodes } } } }), stderr: '', code: 0 }]]));
  const answer = await mrs.list('/code/w', {});
  assert.deepEqual(
    answer.items.map((item) => item.approval),
    [null, { approved: false, left: 2 }],
  );
  assert.match(calls.find((call) => call.endpoint === 'graphql').input.query, /approvedBy\(first: 1\)/);
});

test('a list without GraphQL, a count that fails and a list that is no list are still a list', async () => {
  setup([
    [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*page=1&/, (call) => (/per_page=1&/.test(call.endpoint) ? refused(500, '500 Server Error') : ok({ not: 'a list' }))],
    [/^POST graphql/, refused(400, 'Field not found')],
  ]);
  const answer = await mrs.list('/code/w', { state: 'all', page: 1 });
  assert.deepEqual([answer.ok, answer.items, answer.decorated, answer.counts, answer.nextPage], [true, [], false, { opened: null, merged: null, closed: null, all: null }, null]);
});

test('GraphQL answering with no project leaves the rows as they are', async () => {
  setup(listRoutes([[/^POST graphql/, ok(undefined)]]));
  assert.equal((await mrs.list('/code/w', {})).items.length, 2);
  current.stop();
  setup([
    [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*page=1&/, ok([mr()])],
    [/^POST graphql/, { stdout: JSON.stringify({ data: { project: { mergeRequests: { nodes: [{ iid: '12' }] } } } }), stderr: '', code: 0 }],
  ]);
  const only = await mrs.list('/code/w', {});
  assert.deepEqual([only.items[0].pipeline, only.items[0].approval, only.decorated], [null, null, true]);
  current.stop();
  setup([
    [/^GET projects\/acme%2Fwidgets\/merge_requests\?.*page=1&/, ok([mr()])],
    [/^POST graphql/, { stdout: JSON.stringify({ data: { project: { mergeRequests: { nodes: [] } } } }), stderr: '', code: 0 }],
  ]);
  assert.equal((await mrs.list('/code/w', {})).items[0].approval, null, 'a row GraphQL does not know stays as it is');
});

test('a refusal of GitLab, a bad filter and no project are errors in words, with the remotes when the project is known', async () => {
  setup([[/merge_requests/, refused(403, '403 Forbidden')]]);
  const denied = await mrs.list('/code/w', {});
  assert.equal(denied.code, 'forbidden');
  assert.equal(denied.fullPath, 'acme/widgets');
  assert.deepEqual(await mrs.list('/code/w', { state: 'x' }), { error: 'Not a valid state', code: 'bad-request' });
  current.stop();
  setup([], { remoteUrl: '/local/path.git' });
  assert.equal((await mrs.list('/code/w', {})).code, 'no-project');
});

test('the project of a folder is found once a minute, and an error is not kept', async () => {
  const { calls } = setup([
    [/merge_requests/, ok([], { 'X-Total': '0' })],
    [/^POST graphql/, ok(undefined)],
  ]);
  await mrs.list('/code/w', {});
  await mrs.list('/code/w', {});
  assert.equal(calls.filter((call) => call.args[0] === 'auth').length, 0, 'the auth call is not an api call');
  const first = await target.targetFor('/code/w', null);
  const again = await target.targetFor('/code/w', null);
  assert.equal(first.target, again.target);
  const realNow = Date.now;
  Date.now = () => realNow() + target.TARGET_TTL_MS + 1;
  try {
    assert.notEqual((await target.targetFor('/code/w', null)).target, first.target, 'a stale one is read again');
  } finally {
    Date.now = realNow;
  }
});

test('the status of a folder that is not ready is an error with the status code in it', async () => {
  setup([], { hosts: JSON.stringify({ hosts: [] }) });
  const signedOut = await target.targetFor('/code/w', null);
  assert.equal(signedOut.failure.code, 'glab-auth');
  current.stop();
  setup([], { hosts: '{"hosts": []}' });
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  glab.init({
    runGlab: async () => {
      throw Object.assign(new Error('x'), { code: 'glab-missing' });
    },
  });
  assert.equal((await target.targetFor('/code/w', null)).failure.code, 'glab-missing');
  const remote = require(srcPaths.file('src/main/gitlab/remote'));
  glab.init({ runGlab: async () => ({ stdout: JSON.stringify({ hosts: [{ host: 'gitlab.com', token_source: 'keyring', state: 'success' }] }), stderr: '', code: 0 }) });
  remote.init({
    git: {
      remoteList: async () => {
        throw new Error('not a git folder');
      },
      configListIncludes: async () => [],
    },
  });
  assert.deepEqual((await target.targetFor('/code/w', null)).failure, { error: 'not a git folder', code: 'git-failed' });
});

test('the signed-in user of a host is read once a minute, and a host that does not tell is null', async () => {
  const { calls } = setup([[/^GET user$/, ok({ username: 'ann' })]]);
  assert.equal(await target.currentUser('gitlab.com'), 'ann');
  assert.equal(await target.currentUser('gitlab.com'), 'ann');
  assert.equal(calls.length, 1);
  current.stop();
  setup([[/^GET user$/, ok({ id: 1 })]]);
  assert.equal(await target.currentUser('gitlab.com'), null);
  current.stop();
  setup([]);
  assert.equal(await target.currentUser('gitlab.com'), null);
});
