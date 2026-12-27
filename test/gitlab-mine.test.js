// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a GitLab server has for the user in the projects of the Overview (src/main/gitlab/mine.ts), also one that knows less
// than the newest or that is slow, and the last pipelines of a project in few words (pipelines-brief.ts), with a fake glab.
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fake = require('../testing/gitlab-fake');
const paths = require('../testing/paths');

const { gitlabIssuesForMe, mergeRequestsForMe } = require(paths.file('src/main/gitlab/mine'));
const { briefPipelines, defaultBranch } = require(paths.file('src/main/gitlab/pipelines-brief'));

after(() => {
  fake.uninstall();
});

/** What a server knows is remembered: each test has one of its own. */
let servers = 0;
const newHost = () => `gitlab-${++servers}.example.com`;
const graph = (data) => ({ stdout: JSON.stringify({ data }), stderr: '', code: 0 });
const refusal = (message) => ({ stdout: JSON.stringify({ errors: [{ message }] }), stderr: `glab: ${message}\n`, code: 1 });

/** The questions a server got in GraphQL, each with its text and its variables. */
function serve(answer) {
  const asked = [];
  fake.install((endpoint, _method, body) => {
    if (endpoint !== 'graphql') return null;
    asked.push(body);
    return answer(body, asked.length);
  });
  return asked;
}

const request = (iid, more = {}) => ({
  iid: String(iid),
  title: `Request ${iid}`,
  draft: false,
  createdAt: '2026-12-01T00:00:00Z',
  updatedAt: '2026-12-02T00:00:00Z',
  author: { username: 'ann' },
  project: { fullPath: 'group/shop' },
  headPipeline: null,
  diffStatsSummary: { additions: 5, deletions: 2 },
  approved: false,
  approvalsLeft: 0,
  approvedBy: { nodes: [] },
  reviewers: { nodes: [] },
  ...more,
});
const list = (nodes, hasNextPage = false) => ({ nodes, pageInfo: { hasNextPage } });
const said = (username, reviewState) => ({ username, mergeRequestInteraction: { reviewState } });
const user = (review = [], own = []) => ({ username: 'me', review: list(review), own: list(own) });
const project = (fullPath, merged = []) => ({ fullPath, mergeRequests: { nodes: merged } });

test('the merge requests for the user, theirs and the last merged ones, each in its project, in one question', async () => {
  const asked = serve(() =>
    graph({
      currentUser: { ...user([request(1), request(2), request(3, { project: { fullPath: 'group/site' } })]), own: list([request(2, { draft: true, diffStatsSummary: null })], true) },
      p0: project('Group/Shop', [{ iid: '9', title: 'Merged', mergedAt: '2026-12-10T00:00:00Z', author: { username: 'bob' } }]),
      p1: project('group/site'),
      p2: null,
    }),
  );
  const host = newHost();
  const { repos } = await mergeRequestsForMe({ host, slugs: ['group/shop', 'group/site', 'group/gone'] });
  assert.equal(asked.length, 1);
  assert.deepEqual(asked[0].variables, { p0: 'group/shop', p1: 'group/site', p2: 'group/gone' });
  assert.deepEqual(
    repos['group/shop'].items.map(({ role, number }) => [role, number]),
    [
      ['review', 1],
      ['own', 2],
      ['merged', 9],
    ],
  );
  assert.deepEqual(repos['group/shop'].items[0], {
    role: 'review',
    number: 1,
    title: 'Request 1',
    author: 'ann',
    draft: false,
    review: null,
    checks: null,
    additions: 5,
    deletions: 2,
    createdAt: '2026-12-01T00:00:00Z',
    updatedAt: '2026-12-02T00:00:00Z',
  });
  assert.deepEqual([repos['group/shop'].items[1].additions, repos['group/shop'].items[1].deletions, repos['group/shop'].items[1].draft], [null, null, true], 'the lines it does not say are not zero');
  assert.deepEqual(repos['group/shop'].items[2], { role: 'merged', number: 9, title: 'Merged', author: 'bob', mergedAt: '2026-12-10T00:00:00Z' });
  assert.deepEqual([repos['group/site'].items.length, repos['group/site'].isCut, repos['group/gone'].code], [1, true, 'not-found']);
});

test('what was said of each: approved only by somebody, changes requested, still to approve, and its pipeline', async () => {
  const cases = [
    [{ approved: true, approvedBy: { nodes: [{ username: 'bob' }] } }, 'APPROVED'],
    [{ approved: true }, null],
    [{ approvalsLeft: 2 }, 'REVIEW_REQUIRED'],
    [{ approved: true, approvedBy: { nodes: [{ username: 'bob' }] }, reviewers: { nodes: [said('eve', 'REQUESTED_CHANGES')] } }, 'CHANGES_REQUESTED'],
  ];
  const pipelines = [
    ['SUCCESS', 'SUCCESS'],
    ['FAILED', 'FAILURE'],
    ['RUNNING', 'PENDING'],
    ['CREATED', 'PENDING'],
    ['SKIPPED', null],
    ['CANCELED', null],
    ['CANCELING', null],
  ];
  const all = [...cases.map(([more], at) => request(at + 1, more)), ...pipelines.map(([status], at) => request(at + 11, { headPipeline: { status } }))];
  serve(() => graph({ currentUser: user([], all), p0: project('group/shop') }));
  const { repos } = await mergeRequestsForMe({ host: newHost(), slugs: ['group/shop'] });
  const { items } = repos['group/shop'];
  assert.deepEqual(
    items.slice(0, cases.length).map(({ review }) => review),
    cases.map(([, review]) => review),
  );
  assert.deepEqual(
    items.slice(cases.length).map(({ checks }) => checks),
    pipelines.map(([, checks]) => checks),
  );
});

test('one the user has reviewed waits for them no more, whatever the others said', async () => {
  const states = [
    ['REVIEWED', false],
    ['REQUESTED_CHANGES', false],
    ['APPROVED', false],
    ['UNREVIEWED', true],
    ['REVIEW_STARTED', true],
    ['UNAPPROVED', true],
  ];
  serve(() => graph({ currentUser: user(states.map(([state], at) => request(at, { reviewers: { nodes: [said('bob', 'APPROVED'), said('me', state)] } }))), p0: project('group/shop') }));
  const { repos } = await mergeRequestsForMe({ host: newHost(), slugs: ['group/shop'] });
  assert.deepEqual(
    repos['group/shop'].items.map(({ number }) => number),
    [3, 4, 5],
  );
});

test("many projects are asked about ten at a time, and the user's own lists once", async () => {
  const slugs = Array.from({ length: 23 }, (_, at) => `group/p${at}`);
  const asked = serve(({ query, variables }) =>
    graph({
      ...(query.includes('currentUser') && { currentUser: user([request(1, { project: { fullPath: 'group/p22' } })]) }),
      ...Object.fromEntries(Object.entries(variables).map(([name, slug]) => [name, project(slug)])),
    }),
  );
  const { repos } = await mergeRequestsForMe({ host: newHost(), slugs });
  assert.deepEqual(
    asked.map(({ variables }) => Object.keys(variables).length),
    [10, 10, 3],
  );
  assert.deepEqual(
    asked.map(({ query }) => query.includes('currentUser')),
    [true, false, false],
  );
  assert.deepEqual([Object.keys(repos).length, repos['group/p22'].items.length], [23, 1]);
  serve((_, n) => (n === 2 ? refusal('502 Bad Gateway') : graph({ currentUser: user(), p0: project('group/p0') })));
  assert.match((await mergeRequestsForMe({ host: newHost(), slugs })).error, /502/, 'one of them that fails is not told as projects without any');
});

test('an older server, which does not know a field, an argument or a value, is asked for less, from then on', async () => {
  const refusals = ["Field 'approvalsLeft' doesn't exist on type 'MergeRequest'", "Field 'approvedBy' doesn't accept argument 'first'", "Argument 'sort' on Field 'mergeRequests' has an invalid value (MERGED_AT_DESC)"];
  for (const words of refusals) {
    const host = newHost();
    const asked = serve(({ query }) => (query.includes('approvalsLeft') || query.includes('MERGED_AT_DESC') ? refusal(words) : graph({ currentUser: user([request(1, { approvalsLeft: undefined, approvedBy: undefined, reviewers: undefined })]), p0: { fullPath: 'group/shop' } })));
    const { repos } = await mergeRequestsForMe({ host, slugs: ['group/shop'] });
    assert.deepEqual([repos['group/shop'].items.map(({ number, review }) => [number, review]), asked.length], [[[1, null]], 2], words);
    await mergeRequestsForMe({ host, slugs: ['group/shop'] });
    assert.equal(asked.length, 3);
  }
});

test('a question too complex for a server is made shorter that time only, and one that fails is never taken for an older server', async () => {
  const host = newHost();
  let isBusy = true;
  const asked = serve(({ query }) => (isBusy && query.includes('approvalsLeft') ? refusal('Query has complexity of 330, which exceeds max complexity of 300') : graph({ currentUser: user(), p0: project('group/shop') })));
  assert.equal((await mergeRequestsForMe({ host, slugs: ['group/shop'] })).ok, true);
  assert.equal(asked.length, 2);
  isBusy = false;
  await mergeRequestsForMe({ host, slugs: ['group/shop'] });
  assert.equal(asked.length, 3, 'with one project fewer it may be answered whole');
  assert.match(asked[2].query, /approvalsLeft/);
  for (const words of ['502 Bad Gateway', 'context deadline exceeded (Client.Timeout exceeded while awaiting headers)']) {
    const slow = serve(() => refusal(words));
    assert.ok((await mergeRequestsForMe({ host, slugs: ['group/shop'] })).error);
    assert.equal(slow.length, 1, words);
  }
  // The short question may be refused too, and then nothing is learned of the server.
  const other = newHost();
  const both = serve(() => refusal("Field 'x' doesn't exist on type 'Y'"));
  assert.ok((await mergeRequestsForMe({ host: other, slugs: ['group/shop'] })).error);
  await mergeRequestsForMe({ host: other, slugs: ['group/shop'] });
  assert.equal(both.length, 4);
});

test('what a server leaves out is empty, and takes nothing from the rest', async () => {
  serve(() => graph({ currentUser: user([request(1), { title: 'Bare', project: { fullPath: 'group/shop' } }]), p0: { mergeRequests: { nodes: [{ title: 'Merged' }] } } }));
  const { repos } = await mergeRequestsForMe({ host: newHost(), slugs: ['group/shop'] });
  assert.deepEqual(
    repos['group/shop'].items.map(({ role, number, title, author }) => [role, number, title, author]),
    [
      ['review', 1, 'Request 1', 'ann'],
      ['review', 0, 'Bare', ''],
      ['merged', 0, 'Merged', ''],
    ],
  );
});

test('a server nobody is signed in to says how to sign in', async () => {
  serve(() => graph({ currentUser: null, p0: project('group/shop') }));
  const host = newHost();
  const failed = await mergeRequestsForMe({ host, slugs: ['group/shop'] });
  assert.equal(failed.code, 'glab-auth');
  assert.ok(failed.error.includes(`--hostname ${host}`));
});

const issue = (iid, where, more = {}) => ({ iid, title: `Issue ${iid}`, labels: ['bug'], user_notes_count: 3, created_at: '2026-12-01T00:00:00Z', references: { full: `${where}#${iid}` }, ...more });

test('the issues assigned to the user: one list for the server, and a project that was renamed is found by its new path', async () => {
  const asked = [];
  let next = {};
  const install = () =>
    fake.install((endpoint) => {
      asked.push(endpoint);
      if (endpoint.startsWith('issues?')) return fake.json([issue(4, 'Group/Shop'), issue(7, 'group/new-name'), issue(8, 'group/elsewhere')], next);
      if (endpoint === 'projects/group%2Fold-name') return fake.json({ path_with_namespace: 'group/new-name' });
      if (endpoint === 'projects/group%2Fquiet') return fake.json({});
      return endpoint === 'projects/group%2Fslow' ? fake.failure(502, 'Bad gateway') : null;
    });
  install();
  const where = { host: newHost(), slugs: ['group/shop', 'group/old-name', 'group/quiet', 'group/gone', 'group/slow'] };
  const { repos } = await gitlabIssuesForMe(where);
  assert.equal(asked[0], 'issues?scope=assigned_to_me&state=opened&per_page=100');
  assert.deepEqual(repos['group/shop'], { items: [{ number: 4, title: 'Issue 4', labels: ['bug'], comments: 3, createdAt: '2026-12-01T00:00:00Z' }], isCut: false });
  assert.deepEqual([repos['group/old-name'].items[0].number, repos['group/quiet'].items], [7, []]);
  assert.equal(repos['group/gone'].code, 'not-found');
  assert.match(repos['group/slow'].error, /Bad gateway|502/, 'why nothing can be told of it');
  assert.equal(asked.length, 5, 'one that has some is not asked about');
  asked.length = 0;
  next = { 'X-Next-Page': '2' };
  const again = await gitlabIssuesForMe(where);
  assert.deepEqual(asked.slice(1).toSorted(), ['projects/group%2Fgone', 'projects/group%2Fslow'], 'where a project is now holds an hour');
  assert.equal(again.repos['group/shop'].isCut, true);
  asked.length = 0;
  install(); // seven hours later
  await gitlabIssuesForMe(where);
  assert.equal(asked.length, 5);
});

test('a list of issues that cannot be read is a failure, and one that is no list has none', async () => {
  fake.install(() => fake.failure(401, '401 Unauthorized'));
  assert.ok((await gitlabIssuesForMe({ host: newHost(), slugs: ['a/b'] })).error);
  fake.install((endpoint) => (endpoint.startsWith('issues?') ? fake.json({ message: 'odd' }) : fake.json({ path_with_namespace: 'a/b' })));
  assert.deepEqual((await gitlabIssuesForMe({ host: newHost(), slugs: ['a/b'] })).repos, { 'a/b': { items: [], isCut: false } });
});

const pipeline = (id, more = {}) => ({ id, iid: id - 100, status: 'success', ref: 'main', name: null, created_at: '2026-12-18T20:12:09Z', started_at: null, ...more });
const DIR = '/code/widgets';

test('the last pipelines are two requests, whatever their number: the list, and what it leaves out', async () => {
  const more = [
    { iid: '1', duration: 90, commit: { title: 'Fix the door' } },
    { iid: '2', duration: null, commit: null },
  ];
  const calls = fake.install((endpoint) => {
    if (endpoint === 'graphql') return graph({ project: { pipelines: { nodes: more } } });
    if (endpoint.startsWith('/pipelines?')) return fake.json([pipeline(101, { name: 'Nightly', started_at: '2026-12-18T20:13:00Z' }), pipeline(102, { ref: 'refs/merge-requests/12/head', status: 'running' }), pipeline(103, { iid: null }), { bad: true }], { 'X-Total': '40' });
    return null;
  });
  const { ok, items, total } = await briefPipelines(DIR, { count: 25 });
  assert.deepEqual([ok, total], [true, 40]);
  assert.deepEqual(items, [
    { id: 101, iid: 1, name: 'Nightly', status: 'success', branch: 'main', title: 'Fix the door', startedAt: '2026-12-18T20:13:00Z', took: 90_000 },
    { id: 102, iid: 2, name: '', status: 'running', branch: '!12', title: '', startedAt: '2026-12-18T20:12:09Z', took: null },
    { id: 103, iid: null, name: '', status: 'success', branch: 'main', title: '', startedAt: '2026-12-18T20:12:09Z', took: null },
  ]);
  assert.equal(calls.filter(({ args }) => args[0] === 'api').length, 2);
  await briefPipelines(DIR, { count: 20, ref: 'main', remote: 'origin' });
  assert.ok(calls.some(({ args }) => args[1].endsWith('/pipelines?per_page=20&order_by=id&sort=desc&ref=main')));
});

test('without what the list leaves out the pipelines are told all the same, and without the list there are none to tell', async () => {
  fake.install((endpoint) => (endpoint === 'graphql' ? refusal('502 Bad Gateway') : fake.json([pipeline(101)])));
  const { items, total } = await briefPipelines(DIR, { count: 25 });
  assert.deepEqual([items[0].title, items[0].took, total], ['', null, null]);
  fake.install((endpoint) => (endpoint === 'graphql' ? graph({ project: null }) : fake.json({ odd: true })));
  assert.deepEqual((await briefPipelines(DIR, { count: 25 })).items, []);
  fake.install(() => fake.failure(502, 'Bad gateway'));
  assert.ok((await briefPipelines(DIR, { count: 25 })).error);
  fake.install(() => assert.fail('nobody to ask'), { remotes: [] });
  assert.ok((await briefPipelines(DIR, { count: 25 })).error);
  assert.ok((await defaultBranch(DIR, null)).error);
});

test('the default branch of a project, empty for one with nothing in it yet', async () => {
  const answers = [fake.json({ default_branch: 'trunk' }), fake.json({ default_branch: null }), fake.failure(502, 'Bad gateway')];
  const found = [];
  for (const answer of answers) {
    fake.install(() => answer);
    found.push(await defaultBranch(DIR, null));
  }
  assert.deepEqual(found.slice(0, 2), [
    { ok: true, branch: 'trunk' },
    { ok: true, branch: '' },
  ]);
  assert.ok(found[2].error);
});
