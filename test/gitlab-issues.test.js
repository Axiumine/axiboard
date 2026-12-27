// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/issues.ts and issues-common.ts: the list of a project's issues, the counts beside it, and the
// shapes GitLab's REST answers are read into.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('../testing/gitlab-issues-fake');

const issues = require(srcPaths.file('src/main/gitlab/issues'));
const common = require(srcPaths.file('src/main/gitlab/issues-common'));
after(kit.tearDown);

const LIST = 'GET /issues?';
const STATS = 'GET /issues_statistics?';
const counts = (opened, closed) => kit.answer({ statistics: { counts: { all: opened + closed, closed, opened } } });

test('a page of issues comes with the counts, the next page and the project it is of', async () => {
  const calls = kit.setUp([
    [LIST, kit.answer([kit.issue(), kit.issue({ iid: 9, state: 'closed', confidential: true, discussion_locked: true, weight: 3, closed_at: '2026-12-19T00:00:00Z', labels: ['plain'], assignees: [], milestone: null, author: null })], { 'X-Next-Page': '2', 'X-Total': '251' })],
    [STATS, counts(251, 1920)],
  ]);
  const result = await issues.list(kit.DIR, { filter: { labels: ['backend'], search: 'a&b' } });
  assert.deepEqual(
    calls.map((call) => call.endpoint),
    ['/issues?state=opened&search=a%26b&in=title%2Cdescription&labels=backend&order_by=created_at&sort=desc&with_labels_details=true&per_page=30&page=1', '/issues_statistics?search=a%26b&in=title%2Cdescription&labels=backend'],
  );
  assert.equal(calls[0].method, 'GET');
  assert.equal(result.ok, true);
  assert.deepEqual([result.page, result.nextPage, result.totalCount, result.openCount, result.closedCount], [1, 2, 251, 251, 1920]);
  assert.deepEqual(
    [result.remote, result.nameWithOwner, result.host, result.remotes],
    [
      'origin',
      'acme/widgets',
      'gitlab.com',
      [
        { name: 'origin', slug: 'acme/widgets' },
        { name: 'fork', slug: 'ann/widgets' },
      ],
    ],
  );
  const [first, second] = result.items;
  assert.deepEqual(first, {
    number: 8,
    title: 'Count installs',
    url: 'https://gitlab.com/acme/widgets/-/issues/8',
    state: 'OPEN',
    createdAt: '2026-12-18T06:50:01.067Z',
    closedAt: null,
    updatedAt: '2026-12-18T08:38:33.556Z',
    author: 'ann',
    authorAvatar: 'https://gitlab.com/uploads/-/system/user/avatar/10/avatar.png',
    comments: 2,
    upvotes: 3,
    mergeRequests: 1,
    confidential: false,
    locked: false,
    dueDate: '2027-02-01',
    weight: null,
    type: 'issue',
    labels: [
      { id: 'backend', name: 'backend', color: 'e44d2a', textColor: 'FFFFFF', description: 'Backend work', scoped: false },
      { id: 'type::feature', name: 'type::feature', color: 'a8d695', textColor: '1F1E24', description: '', scoped: true },
    ],
    assignees: [{ id: '20', login: 'bob', name: 'BOB', avatar: 'https://gitlab.com/uploads/-/system/user/avatar/20/avatar.png' }],
    milestone: { id: '7324679', number: 146, title: '19.8' },
  });
  assert.deepEqual([second.state, second.confidential, second.locked, second.weight, second.author, second.milestone, second.labels[0].name], ['CLOSED', true, true, 3, 'ghost', null, 'plain']);
});

test('the pages after the first keep their counts: only the list is asked for', async () => {
  const calls = kit.setUp([[LIST, kit.answer([], { 'X-Next-Page': '', 'X-Total': '' })]]);
  const result = await issues.list(kit.DIR, { filter: { state: 'closed' }, page: 3, remote: 'fork' });
  assert.equal(calls.length, 1);
  assert.match(calls[0].endpoint, /state=closed.*page=3$/);
  assert.match(calls[0].args[1], /^projects\/ann%2Fwidgets\/issues/);
  assert.deepEqual([result.items, result.nextPage, result.totalCount, result.openCount, result.closedCount, result.remote], [[], null, null, null, null, 'fork']);
});

test('a list whose counts cannot be read is still a list', async () => {
  kit.setUp([
    [LIST, kit.answer([kit.issue()])],
    [STATS, kit.refusal(500, '500 Internal Server Error')],
  ]);
  const unreadable = await issues.list(kit.DIR);
  assert.deepEqual([unreadable.ok, unreadable.items.length, unreadable.openCount], [true, 1, null]);
  kit.setUp([
    [LIST, kit.answer([])],
    [STATS, kit.answer({ statistics: 'none' })],
  ]);
  assert.equal((await issues.list(kit.DIR)).closedCount, null);
  kit.setUp([
    [LIST, kit.answer({ not: 'a list' })],
    [STATS, counts(0, 0)],
  ]);
  assert.deepEqual(await issues.list(kit.DIR).then((r) => [r.items, r.openCount]), [[], 0]);
});

test('a request that is not a filter or a page is refused before GitLab is asked', async () => {
  const calls = kit.setUp([]);
  assert.deepEqual(await issues.list(kit.DIR, { filter: { state: 'x' } }), { error: 'Not a filter GitLab can take', code: 'bad-request' });
  for (const page of [0, -1, 1.5, '2', null]) assert.deepEqual(await issues.list(kit.DIR, { page }), { error: 'Not a page number', code: 'bad-request' }, String(page));
  assert.equal(calls.length, 0);
});

test('a project without its issues, a refusal and a folder without a GitLab remote are said in words', async () => {
  kit.setUp([
    [LIST, kit.refusal(403, '403 Forbidden')],
    [STATS, kit.refusal(403, '403 Forbidden')],
  ]);
  const off = await issues.list(kit.DIR);
  assert.equal(off.code, 'forbidden');
  assert.match(off.error, /may be turned off/);
  assert.equal(off.nameWithOwner, 'acme/widgets');
  kit.setUp([[LIST, kit.refusal(404, '404 Project Not Found')]]);
  assert.match((await issues.list(kit.DIR)).error, /may be turned off/);
  kit.setUp([[LIST, kit.refusal(429, '429 Too Many Requests')]]);
  const busy = await issues.list(kit.DIR);
  assert.deepEqual([busy.code, /may be turned off/.test(busy.error)], ['rate-limited', false]);
  kit.setUp([], [{ name: 'origin', url: 'git@example.org:acme/widgets.git' }]);
  const none = await issues.list(kit.DIR);
  assert.deepEqual([none.code, none.error], ['no-remote', 'This repository has no GitLab remote.']);
});

test('the hosts glab is signed in to are read once for a while, and trusted as GitLab', async () => {
  const remotes = [{ name: 'origin', url: 'git@git.example.com:acme/widgets.git' }];
  let asked = 0;
  const calls = kit.setUp(
    [
      [LIST, kit.answer([])],
      [STATS, counts(0, 0)],
    ],
    remotes,
  );
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  glab.init({
    runGlab: async (args) => {
      if (args[0] === 'auth') {
        asked++;
        return { stdout: JSON.stringify({ hosts: [{ host: 'git.example.com', state: 'success', token_source: 'config' }] }), stderr: '', code: 0 };
      }
      calls.push(args);
      return args[1].includes('statistics') ? counts(0, 0) : kit.answer([]);
    },
  });
  assert.equal((await issues.list(kit.DIR)).host, 'git.example.com');
  await issues.list(kit.DIR);
  assert.equal(asked, 1);
  common.forgetHosts();
  glab.init({ runGlab: async () => ({ stdout: 'not json', stderr: 'glab: boom', code: 1 }) });
  assert.equal((await issues.list(kit.DIR)).code, 'glab-failed', 'a glab that fails is the reason, and not that there is no remote');
  common.forgetHosts();
  kit.setUp([], [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }]);
  glab.init({ runGlab: async () => ({ stdout: 'not json', stderr: 'glab: boom', code: 1 }) });
  assert.equal((await issues.list(kit.DIR)).code, 'no-remote', 'no other server is among the remotes: there is nothing glab could tell');
});

test('what GitLab gives is read into shapes of the view, and what it leaves out into plain defaults', () => {
  assert.deepEqual(common.personOf('git.example.com', { id: 5, username: 'cy', name: 'Cy', avatar_url: '/uploads/a.png' }), { id: '5', login: 'cy', name: 'Cy', avatar: 'https://git.example.com/uploads/a.png' });
  assert.deepEqual(common.personOf('h', null), { id: '0', login: 'ghost', name: '', avatar: null });
  assert.equal(common.absolute('h', '//evil.example/x'), null);
  assert.equal(common.absolute('h', 'javascript:alert(1)'), null);
  assert.equal(common.absolute('h', 'http://x/y'), 'http://x/y');
  assert.equal(common.absolute('h', ''), null);
  assert.deepEqual(common.labelOf('bug'), { id: 'bug', name: 'bug', color: '', textColor: '', description: '', scoped: false });
  assert.equal(common.milestoneOf({ id: 1, title: '' }), null);
  assert.equal(common.milestoneOf(null), null);
  assert.deepEqual(common.milestoneOf({ id: 1, iid: 2, title: 'v1' }), { id: '1', number: 2, title: 'v1', dueOn: null, state: 'active' });
  assert.deepEqual([common.rec([]), common.rec('x'), common.rec({ a: 1 })], [null, null, { a: 1 }]);
  assert.deepEqual([common.list('x'), common.str(5), common.num('5'), common.num(NaN), common.flag(1), common.text('')], [[], '', 0, 0, false, null]);
  assert.deepEqual([1, 2_000_000_001, 0, 1.5, '1'].map(common.validNumber), [1, null, null, null, null]);
  assert.deepEqual(issues.rowOf('h', null).title, '');
});

test('when no project is found the hosts are asked for again next time: a host signed in to meanwhile counts', async () => {
  let asked = 0;
  kit.setUp([], [{ name: 'origin', url: 'git@example.org:acme/widgets.git' }]);
  const glab = require(srcPaths.file('src/main/gitlab/glab'));
  glab.init({
    runGlab: async (args) => {
      if (args[0] === 'auth') {
        asked++;
        return { stdout: JSON.stringify({ hosts: [] }), stderr: '', code: 0 };
      }
      return kit.refusal(404, '404 Not Found');
    },
  });
  await issues.list(kit.DIR);
  await issues.list(kit.DIR);
  assert.equal(asked, 2);
});
