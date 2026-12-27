// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/issues-detail.ts, issues-notes.ts and issues-viewer.ts: an issue's page (the issue, its notes as messages
// and events, the reactions, the merge requests that mention it, what the account may do).
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('../testing/gitlab-issues-fake');

const detail = require(srcPaths.file('src/main/gitlab/issues-detail'));
const notes = require(srcPaths.file('src/main/gitlab/issues-notes'));
const viewers = require(srcPaths.file('src/main/gitlab/issues-viewer'));
after(kit.tearDown);

const ANN = kit.USER('ann', 10);
const BOB = kit.USER('bob', 20);
const note = (id, extra = {}) => ({ id, type: null, body: `note ${id}`, author: ANN, created_at: '2026-12-18T07:00:00.000Z', updated_at: '2026-12-18T07:00:00.000Z', system: false, noteable_type: 'Issue', ...extra });
const system = (id, body, extra = {}) => note(id, { body, system: true, author: BOB, ...extra });
const award = (id, name, user) => ({ id, name, user, awardable_type: 'Note' });
const ME = { id: 10, username: 'ann', is_admin: false };
const PROJECT = { id: 1, permissions: { project_access: { access_level: 30 }, group_access: null } };

/** The routes of an issue page whose notes are `list`; `more` can add or replace some. */
function page(list, more = []) {
  return [
    ...more,
    ['GET /issues?iids[]=8', kit.answer([kit.issue()])],
    ['GET /issues/8/notes?', kit.answer(list, { 'X-Total': String(list.length), 'X-Next-Page': '' })],
    ['GET /issues/8/award_emoji', kit.answer([award(1, 'thumbsup', ANN), award(2, 'thumbsup', BOB), award(3, 'tada', BOB), { id: 4, user: BOB }])],
    ['GET /issues/8/related_merge_requests', kit.answer([{ iid: 12, title: 'Fix it', web_url: 'https://gitlab.com/acme/widgets/-/merge_requests/12', state: 'merged', draft: false, author: BOB }])],
    ['GET /labels?', kit.answer([{ id: 999, name: 'ops', color: '#111111', text_color: '#ffffff' }])],
    ['GET user', kit.answer(ME)],
    ['GET /$', kit.answer(PROJECT)],
  ];
}

test('an issue comes with its description, its sidebar, its reactions, the merge requests and what the account may do', async () => {
  kit.setUp(page([]));
  const result = await detail.detail(kit.DIR, { number: 8 });
  assert.equal(result.ok, true);
  const { issue, timeline } = result;
  assert.deepEqual([issue.number, issue.id, issue.title, issue.state, issue.locked, issue.confidential, issue.dueDate, issue.weight, issue.type, issue.reference, issue.commentCount], [8, 'description', 'Count installs', 'OPEN', false, false, '2027-02-01', null, 'issue', 'acme/widgets#8', 2]);
  assert.deepEqual(
    issue.labels.map((label) => label.name),
    ['backend', 'type::feature'],
  );
  assert.deepEqual([issue.assignees[0].login, issue.milestone.title, issue.relatedMergeRequests], ['bob', '19.8', [{ number: 12, title: 'Fix it', url: 'https://gitlab.com/acme/widgets/-/merge_requests/12', state: 'merged', draft: false, author: 'bob' }]]);
  assert.deepEqual(issue.can, { update: true, close: true, reopen: true, react: true, write: true, delete: false, comment: true });
  const { message } = issue;
  assert.deepEqual([message.id, message.kind, message.author, message.body, message.mine, message.editedAt, message.can], ['description', 'comment', 'ann', '## Problem\n\nBroken ![x](/uploads/abc/x.png)', true, '2026-12-18T08:38:33.556Z', { update: true, delete: true, react: true }]);
  assert.deepEqual(message.reactions, [
    { name: 'thumbsup', count: 2, mine: true, mineId: '1', users: ['ann', 'bob'] },
    { name: 'tada', count: 1, mine: false, mineId: null, users: ['bob'] },
  ]);
  assert.deepEqual(timeline, { items: [], totalCount: null, nextPage: null });
  assert.equal(result.nameWithOwner, 'acme/widgets');
});

test("the notes are messages with their reactions and edits, and system notes are events in the view's words", async () => {
  const bodies = [
    'added ~2492649 ~999 labels and removed ~3 label',
    'removed ~999 label',
    'removed ~77 label',
    'closed',
    'closed via merge request [!12](https://gitlab.com/acme/widgets/-/merge_requests/12)',
    'reopened',
    'changed title from **Old** to **New** to **x**',
    'changed title from **x**',
    'assigned to @bob and unassigned @ann',
    'assigned to @bob @cy',
    'unassigned @ann',
    'changed milestone to %"19.8"',
    'changed milestone to %5',
    'removed milestone',
    'changed due date to January 1, 2027',
    'removed due date',
    'mentioned in merge request !5',
    'marked this issue as confidential',
    'made this issue visible to everyone',
    'locked the discussion in this issue',
    'unlocked the discussion in this issue',
    'changed the description',
    'created branch [fix-8](https://gitlab.com/acme/widgets/-/tree/fix-8)',
  ];
  const list = [note(100, { body: 'First **note**', updated_at: '2026-12-18T09:00:00.000Z', internal: true }), ...bodies.map((body, at) => system(200 + at, body)), note(101, { author: BOB })];
  const calls = kit.setUp(page(list, [['GET /issues/8/notes/100/award_emoji', kit.answer([award(7, 'heart', BOB)])]]));
  const { timeline, issue } = await detail.detail(kit.DIR, { number: 8 });
  const [first] = timeline.items;
  assert.deepEqual(
    [first.kind, first.id, first.url, first.author, first.body, first.mine, first.internal, first.editedAt, first.reactions],
    ['comment', '100', 'https://gitlab.com/acme/widgets/-/issues/8#note_100', 'ann', 'First **note**', true, true, '2026-12-18T09:00:00.000Z', [{ name: 'heart', count: 1, mine: false, mineId: null, users: ['bob'] }]],
  );
  const events = timeline.items.filter((item) => item.kind === 'event');
  const brief = events.map(({ type, subject, message, from, to, labels }) => [type, subject, message, from, to, labels && labels.map((label) => `${label.name}:${label.color}`).join(',')].filter((value) => value !== undefined));
  assert.deepEqual(brief, [
    ['labeled', 'backend:e44d2a,ops:111111'],
    ['unlabeled', 'type::feature:a8d695'],
    ['unlabeled', 'ops:111111'],
    ['unlabeled', 'a label:'],
    ['closed'],
    ['closed', 'merge request !12'],
    ['reopened'],
    ['renamed', 'Old', 'New** to **x'],
    ['system', 'changed title from x'],
    ['assigned', 'bob'],
    ['unassigned', 'ann'],
    ['assigned', 'bob, cy'],
    ['unassigned', 'ann'],
    ['milestoned', '19.8'],
    ['milestoned', 'a milestone'],
    ['demilestoned'],
    ['due', 'January 1, 2027'],
    ['undue'],
    ['referenced', 'merge request !5'],
    ['confidential'],
    ['public'],
    ['locked'],
    ['unlocked'],
    ['described'],
    ['system', 'created branch fix-8'],
  ]);
  assert.equal(events[0].actor, 'bob');
  const last = timeline.items.at(-1);
  assert.deepEqual([last.id, last.mine, last.can, issue.id], ['101', false, { update: false, delete: false, react: true }, 'description'], "a note of someone else is not the account's to change");
  assert.equal(calls.filter((call) => call.endpoint.includes('/labels?')).length, 1, "the project's labels are read once, for the notes that name some");
  assert.equal(calls.filter((call) => /notes\/\d+\/award_emoji/.test(call.endpoint)).length, 2, 'system notes have no reactions to ask for');
});

test('a later page of notes asks for the notes alone', async () => {
  const calls = kit.setUp(page([note(110)]).map((route) => (route[0].startsWith('GET /issues/8/notes?') ? ['GET /issues/8/notes?', kit.answer([note(110)], { 'X-Next-Page': '3', 'X-Total': '70' })] : route)));
  const result = await detail.detail(kit.DIR, { number: 8, page: 2 });
  assert.deepEqual([result.ok, result.issue, result.timeline.nextPage, result.timeline.totalCount, result.timeline.items.length], [true, undefined, 3, 70, 1]);
  assert.equal(result.timeline.items[0].url, 'https://gitlab.com/acme/widgets/-/issues/8#note_110');
  assert.deepEqual(
    calls.filter((call) => !call.endpoint.startsWith('/issues/8/notes/110')).map((call) => call.endpoint),
    ['/issues/8/notes?sort=asc&order_by=created_at&per_page=30&page=2', 'user', '/'],
  );
});

test("the account's role decides what it may do, and an account that cannot be read may do nothing", () => {
  const viewer = (level, extra = {}) => ({ id: '10', login: 'ann', admin: false, level, ...extra });
  assert.deepEqual(detail.canOf(null, '10', false), { update: false, close: false, reopen: false, react: false, write: false, delete: false, comment: false });
  assert.deepEqual(detail.canOf(viewer(10), '20', false), { update: false, close: false, reopen: false, react: true, write: false, delete: false, comment: true });
  assert.equal(detail.canOf(viewer(10), '10', false).close, true, 'the author may close their own issue');
  assert.equal(detail.canOf(viewer(10), '20', true).comment, true, 'a member may comment on a locked discussion');
  assert.equal(detail.canOf(viewer(0), '20', true).comment, false);
  assert.equal(detail.canOf(viewer(0), '20', false).comment, true);
  assert.deepEqual([detail.canOf(viewer(20), '20', false).write, detail.canOf(viewer(20), '20', false).delete], [true, false]);
  assert.deepEqual([detail.canOf(viewer(50), '20', false).delete, detail.canOf(viewer(0, { admin: true }), '20', true).delete], [true, true]);
  assert.equal(notes.mayEdit(viewer(40), '20'), true, 'a maintainer may edit what others wrote');
  assert.equal(notes.mayEdit(viewer(30), '20'), false);
  assert.equal(notes.mayEdit(null, '20'), false);
});

test('an account or a project that cannot be read leaves the page to read, with nothing to change', async () => {
  kit.setUp(page([note(100)], [['GET user', kit.refusal(401, '401 Unauthorized')]]));
  const anonymous = await detail.detail(kit.DIR, { number: 8 });
  assert.deepEqual([anonymous.issue.can.update, anonymous.issue.can.comment, anonymous.issue.message.can.react, anonymous.timeline.items[0].can.update], [false, false, false, false]);
  kit.setUp(page([note(100, { author: BOB })], [['GET /$', kit.refusal(403, '403 Forbidden')]]));
  const guest = await detail.detail(kit.DIR, { number: 8 });
  assert.deepEqual([guest.issue.can.write, guest.issue.can.update, guest.issue.can.comment, guest.timeline.items[0].can.update], [false, true, true, false]);
  kit.setUp(page([], [['GET user', kit.answer({ username: 'x' })]]));
  assert.equal((await detail.detail(kit.DIR, { number: 8 })).issue.can.react, false, 'an answer without an id is no account');
  kit.setUp(
    page(
      [],
      [
        ['GET /$', kit.answer({ id: 1, permissions: { group_access: { access_level: 50 } } })],
        ['GET user', kit.answer({ ...ME, is_admin: true })],
      ],
    ),
  );
  assert.equal((await detail.detail(kit.DIR, { number: 8 })).issue.can.delete, true);
});

test('the account is asked for once for a while, and asked again when it could not be read', async () => {
  const calls = kit.setUp(page([]));
  await detail.detail(kit.DIR, { number: 8 });
  await detail.detail(kit.DIR, { number: 8 });
  assert.equal(calls.filter((call) => call.endpoint === 'user').length, 1);
  viewers.forgetViewers();
  await detail.detail(kit.DIR, { number: 8 });
  assert.equal(calls.filter((call) => call.endpoint === 'user').length, 2);
  const failing = kit.setUp(page([], [['GET user', kit.refusal(401, '401 Unauthorized')]]));
  await detail.detail(kit.DIR, { number: 8 });
  await detail.detail(kit.DIR, { number: 8 });
  assert.equal(failing.filter((call) => call.endpoint === 'user').length, 2);
});

test('an issue that is not there, a page that cannot be read and a bad request are said in words', async () => {
  kit.setUp(page([], [['GET /issues?iids[]=8', kit.answer([])]]));
  assert.deepEqual(await detail.detail(kit.DIR, { number: 8 }).then((r) => [r.code, r.nameWithOwner]), ['not-found', 'acme/widgets']);
  kit.setUp(page([], [['GET /issues?iids[]=8', kit.refusal(403, '403 Forbidden')]]));
  assert.equal((await detail.detail(kit.DIR, { number: 8 })).code, 'forbidden');
  kit.setUp(page([], [['GET /issues/8/notes?', kit.refusal(500, '500 Internal Server Error')]]));
  assert.equal((await detail.detail(kit.DIR, { number: 8 })).ok, undefined);
  assert.deepEqual(await detail.detail(kit.DIR, { number: 'x' }), { error: 'Not an issue number', code: 'bad-request' });
  assert.deepEqual(await detail.detail(kit.DIR, { number: 8, page: 0 }), { error: 'Not a page number', code: 'bad-request' });
  assert.deepEqual(await detail.detail(kit.DIR), { error: 'Not an issue number', code: 'bad-request' });
  kit.setUp([], [{ name: 'origin', url: '/somewhere' }]);
  assert.equal((await detail.detail(kit.DIR, { number: 8 })).code, 'no-remote');
});

test('reactions that cannot be read, merge requests that cannot be read and many notes are all taken as they come', async () => {
  const many = Array.from({ length: 8 }, (_, at) => note(300 + at));
  const calls = kit.setUp(
    page(many, [
      ['GET /issues/8/award_emoji', kit.refusal(404, '404 Not Found')],
      ['GET /issues/8/related_merge_requests', kit.refusal(404, '404 Not Found')],
      ['GET /issues/8/notes/30', kit.refusal(500, '500')],
    ]),
  );
  const result = await detail.detail(kit.DIR, { number: 8 });
  assert.deepEqual([result.issue.message.reactions, result.issue.relatedMergeRequests, result.timeline.items.length, result.timeline.items[7].reactions], [[], [], 8, []]);
  assert.equal(calls.filter((call) => /notes\/\d+\/award_emoji/.test(call.endpoint)).length, 8);
  assert.deepEqual(notes.reactionsOf('nothing', null), []);
  assert.deepEqual(notes.reactionsOf([{ name: 'x' }], null), [{ name: 'x', count: 1, mine: false, mineId: null, users: [''] }]);
  assert.equal(notes.plain('[a](u) **b** `c`  d'), 'a b c d');
  assert.equal(notes.namesLabels('added ~1 label'), true);
});

test('a closed issue with a weight, and notes and awards that are not what they should be, are read as far as they go', async () => {
  const list = [system(400, 'added ~x labels'), system(401, 'assigned to @'), 'garbage', note(402, { body: '' })];
  kit.setUp(
    page(list, [
      ['GET /issues?iids[]=8', kit.answer([kit.issue({ state: 'closed', weight: 5, issue_type: undefined, discussion_locked: true })])],
      ['GET /issues/8/related_merge_requests', kit.answer(['no merge request'])],
      ['GET /issues/8/award_emoji', kit.answer([null, { id: 9, name: 'eyes' }])],
    ]),
  );
  const result = await detail.detail(kit.DIR, { number: 8 });
  assert.deepEqual([result.issue.state, result.issue.weight, result.issue.type, result.issue.locked, result.issue.relatedMergeRequests[0].number], ['CLOSED', 5, 'issue', true, 0]);
  assert.deepEqual(result.issue.message.reactions, [{ name: 'eyes', count: 1, mine: false, mineId: null, users: [''] }]);
  assert.deepEqual(
    result.timeline.items.map((item) => [item.type ?? item.kind, item.labels ?? item.subject ?? item.body]),
    [
      ['labeled', []],
      ['assigned', ''],
      ['comment', ''],
      ['comment', ''],
    ],
  );
});
