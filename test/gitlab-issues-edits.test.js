// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/gitlab/issues-edits.ts: every change the GitLab Issues view makes, the check of each kind's fields, and the
// REST request each one makes.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const kit = require('../testing/gitlab-issues-fake');

const edits = require(srcPaths.file('src/main/gitlab/issues-edits'));
after(kit.tearDown);

const OK = kit.answer({ iid: 8 });

/** Makes one change and gives back what it asked of GitLab: [method, endpoint, body] and the answer. */
async function change(params) {
  const calls = kit.setUp([['', OK]]);
  const answer = await edits.edit(kit.DIR, params);
  return { answer, request: calls.length ? [calls[0].method, calls[0].endpoint, calls[0].body] : null, calls };
}

const CASES = [
  [
    { kind: 'create', title: ' New ', body: 'Text', labels: ['a', 'type::b'], assigneeIds: ['10', '20'], milestoneId: '5', confidential: true, dueDate: '2027-01-02' },
    'POST',
    '/issues',
    { title: 'New', description: 'Text', labels: 'a,type::b', assignee_ids: [10, 20], milestone_id: 5, confidential: true, due_date: '2027-01-02' },
    'Issue created.',
  ],
  [{ kind: 'create', title: 'Bare' }, 'POST', '/issues', { title: 'Bare', description: '', labels: '', assignee_ids: [] }, 'Issue created.'],
  [{ kind: 'title', number: 8, title: ' Renamed ' }, 'PUT', '/issues/8', { title: 'Renamed' }, 'Title saved.'],
  [{ kind: 'body', number: 8, body: '' }, 'PUT', '/issues/8', { description: '' }, 'Description saved.'],
  [{ kind: 'close', number: 8 }, 'PUT', '/issues/8', { state_event: 'close' }, 'Issue closed.'],
  [{ kind: 'reopen', number: 8 }, 'PUT', '/issues/8', { state_event: 'reopen' }, 'Issue reopened.'],
  [{ kind: 'labels', number: 8, add: ['a'], remove: ['b', 'type::c'] }, 'PUT', '/issues/8', { add_labels: 'a', remove_labels: 'b,type::c' }, 'Labels saved.'],
  [{ kind: 'assignees', number: 8, assigneeIds: ['10'] }, 'PUT', '/issues/8', { assignee_ids: [10] }, 'Assignees saved.'],
  [{ kind: 'assignees', number: 8, assigneeIds: [] }, 'PUT', '/issues/8', { assignee_ids: [] }, 'Assignees saved.'],
  [{ kind: 'milestone', number: 8, milestoneId: '5' }, 'PUT', '/issues/8', { milestone_id: 5 }, 'Milestone saved.'],
  [{ kind: 'milestone', number: 8 }, 'PUT', '/issues/8', { milestone_id: 0 }, 'Milestone removed.'],
  [{ kind: 'due-date', number: 8, dueDate: '2027-03-04' }, 'PUT', '/issues/8', { due_date: '2027-03-04' }, 'Due date saved.'],
  [{ kind: 'due-date', number: 8 }, 'PUT', '/issues/8', { due_date: null }, 'Due date removed.'],
  [{ kind: 'confidential', number: 8, confidential: true }, 'PUT', '/issues/8', { confidential: true }, 'Issue made confidential.'],
  [{ kind: 'confidential', number: 8, confidential: false }, 'PUT', '/issues/8', { confidential: false }, 'Issue made public.'],
  [{ kind: 'lock', number: 8 }, 'PUT', '/issues/8', { discussion_locked: true }, 'Discussion locked.'],
  [{ kind: 'unlock', number: 8 }, 'PUT', '/issues/8', { discussion_locked: false }, 'Discussion unlocked.'],
  [{ kind: 'comment', number: 8, body: 'Hello' }, 'POST', '/issues/8/notes', { body: 'Hello' }, 'Comment added.'],
  [{ kind: 'comment-edit', number: 8, noteId: 101, body: 'Edited' }, 'PUT', '/issues/8/notes/101', { body: 'Edited' }, 'Comment saved.'],
  [{ kind: 'comment-delete', number: 8, noteId: 101 }, 'DELETE', '/issues/8/notes/101', null, 'Comment deleted.'],
  [{ kind: 'react', number: 8, name: 'thumbsup' }, 'POST', '/issues/8/award_emoji', { name: 'thumbsup' }, ''],
  [{ kind: 'react', number: 8, noteId: 101, name: 'tada' }, 'POST', '/issues/8/notes/101/award_emoji', { name: 'tada' }, ''],
  [{ kind: 'unreact', number: 8, awardId: 3 }, 'DELETE', '/issues/8/award_emoji/3', null, ''],
  [{ kind: 'unreact', number: 8, noteId: 101, awardId: 3 }, 'DELETE', '/issues/8/notes/101/award_emoji/3', null, ''],
  [{ kind: 'delete', number: 8, confirmed: true }, 'DELETE', '/issues/8', null, 'Issue deleted.'],
];

test('each change is one request to GitLab, with the body the kind makes of its fields', async () => {
  for (const [params, method, endpoint, body, message] of CASES) {
    const { answer, request } = await change({ ...params, remote: 'origin' });
    assert.deepEqual(request, [method, endpoint, body], JSON.stringify(params));
    assert.deepEqual(answer, { ok: true, kind: params.kind, message, result: { iid: 8 } }, params.kind);
  }
});

test('a change on the other remote goes to that project', async () => {
  const { calls } = await change({ kind: 'close', number: 8, remote: 'fork' });
  assert.match(calls[0].args[1], /^projects\/ann%2Fwidgets\/issues\/8$/);
});

test('a change that is not valid is refused before GitLab hears of it', async () => {
  const bad = [
    [null, 'Nothing to change'],
    [[], 'Nothing to change'],
    [{}, 'Unknown issue change: undefined'],
    [{ kind: 'toString' }, 'Unknown issue change: toString'],
    [{ kind: 'close' }, 'A close change needs number'],
    [{ kind: 'close', number: 0 }, 'Not a valid number'],
    [{ kind: 'close', number: 8, extra: 1 }, 'A close change takes no extra'],
    [{ kind: 'title', number: 8, title: 'a\nb' }, 'Not a valid title'],
    [{ kind: 'title', number: 8, title: '  ' }, 'Not a valid title'],
    [{ kind: 'comment', number: 8, body: '  ' }, 'Not a valid body'],
    [{ kind: 'labels', number: 8, add: [], remove: [] }, 'Nothing to change.'],
    [{ kind: 'labels', number: 8, add: ['a,b'], remove: [] }, 'Not a valid add'],
    [{ kind: 'labels', number: 8, add: [''], remove: [] }, 'Not a valid add'],
    [{ kind: 'assignees', number: 8, assigneeIds: ['x'] }, 'Not a valid assigneeIds'],
    [{ kind: 'milestone', number: 8, milestoneId: 5 }, 'Not a valid milestoneId'],
    [{ kind: 'due-date', number: 8, dueDate: '2027-13-45' }, 'Not a valid dueDate'],
    [{ kind: 'due-date', number: 8, dueDate: 'tomorrow' }, 'Not a valid dueDate'],
    [{ kind: 'react', number: 8, name: 'no spaces' }, 'Not a valid name'],
    [{ kind: 'unreact', number: 8 }, 'A unreact change needs awardId'],
    [{ kind: 'delete', number: 8, confirmed: false }, 'Deleting an issue needs confirming.'],
    [{ kind: 'delete', number: 8 }, 'A delete change needs confirmed'],
    [{ kind: 'confidential', number: 8, confidential: 'yes' }, 'Not a valid confidential'],
  ];
  const calls = kit.setUp([['', OK]]);
  for (const [params, error] of bad) assert.deepEqual(await edits.edit(kit.DIR, params), { error, code: 'bad-request' }, JSON.stringify(params));
  assert.deepEqual(await edits.edit(kit.DIR), { error: 'Unknown issue change: undefined', code: 'bad-request' });
  assert.equal(calls.length, 0);
});

test('what GitLab refuses is said in plain words, and a folder without a project says so', async () => {
  kit.setUp([['', kit.refusal(404, '404 Not Found')]]);
  const gone = await edits.edit(kit.DIR, { kind: 'comment-delete', number: 8, noteId: 1 });
  assert.deepEqual([gone.code, /no longer has it/.test(gone.error), gone.nameWithOwner], ['not-found', true, 'acme/widgets']);
  kit.setUp([['', kit.refusal(403, '403 Forbidden')]]);
  assert.match((await edits.edit(kit.DIR, { kind: 'delete', number: 8, confirmed: true })).error, /your role in the project/);
  kit.setUp([['', kit.refusal(400, 'title is too long')]]);
  assert.equal((await edits.edit(kit.DIR, { kind: 'title', number: 8, title: 'x' })).code, 'glab-failed');
  kit.setUp([], [{ name: 'origin', url: 'git@example.org:a/b.git' }]);
  assert.equal((await edits.edit(kit.DIR, { kind: 'close', number: 8 })).code, 'no-remote');
});

test('an issue created on the project answers with its number', async () => {
  const calls = kit.setUp([['POST /issues', kit.answer({ iid: 9, web_url: 'https://gitlab.com/acme/widgets/-/issues/9' }, {}, '201 Created')]]);
  const answer = await edits.edit(kit.DIR, { kind: 'create', title: 'x' });
  assert.deepEqual([answer.ok, answer.result.iid], [true, 9]);
  assert.equal(calls[0].args.includes('--input'), true);
});

test('a refusal for lack of a role makes the next page read the account again', async () => {
  const calls = kit.setUp([
    ['PUT /issues/8', kit.refusal(403, '403 Forbidden')],
    ['GET user', kit.answer({ id: 10, username: 'ann' })],
    ['GET /$', kit.answer({ id: 1 })],
    ['GET /issues?iids', kit.answer([kit.issue()])],
    ['GET /issues/8/', kit.answer([])],
  ]);
  const detail = require(srcPaths.file('src/main/gitlab/issues-detail'));
  await detail.detail(kit.DIR, { number: 8 });
  await detail.detail(kit.DIR, { number: 8 });
  assert.equal(calls.filter((call) => call.endpoint === 'user').length, 1);
  await edits.edit(kit.DIR, { kind: 'close', number: 8 });
  await detail.detail(kit.DIR, { number: 8 });
  assert.equal(calls.filter((call) => call.endpoint === 'user').length, 2);
});
