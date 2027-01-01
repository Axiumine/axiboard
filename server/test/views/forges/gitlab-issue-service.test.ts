// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's issues for the issue pages (src/views/gitlab/issue-service.ts, issue-actions.ts, issue-start.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IssueRead } from '../../../src/views/forges/issue-service';
import { gitlabIssues } from '../../../src/views/gitlab/issue-service';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF, scriptedDialogs } from '../../support/forges';

const CAN_ALL = { update: true, close: true, reopen: true, react: true, write: true, delete: true, comment: true };
const CAN_NOTHING = { update: false, close: false, reopen: false, react: false, write: false, delete: false, comment: false };

const URL_OF = 'https://git.example.test/g/p/-/issues/7';

const note = (given: Record<string, unknown> = {}) => ({
  kind: 'comment',
  id: '31',
  url: `${URL_OF}#note_31`,
  author: 'bob',
  authorName: 'Bob',
  avatar: null,
  body: 'Same ![a](/uploads/x/a.png)',
  createdAt: null,
  editedAt: null,
  mine: false,
  internal: false,
  can: { update: true, delete: true, react: true },
  reactions: [{ name: 'heart', count: 2, mine: true, mineId: '9', users: [] }],
  ...given,
});

const description = note({ id: 'description', url: URL_OF, author: 'ann', body: 'Text', reactions: [] });

const head = (given: Record<string, unknown> = {}) => ({
  number: 7,
  title: 'Broken',
  url: URL_OF,
  state: 'OPEN',
  locked: false,
  confidential: false,
  createdAt: null,
  dueDate: null,
  weight: null,
  reference: '#7',
  message: description,
  labels: [
    { id: '1', name: 'bug' },
    { id: '2', name: 'ui' },
  ],
  assignees: [
    { id: 'u1', login: 'ann' },
    { id: 'u2', login: 'bob' },
  ],
  milestone: { id: 'm1', number: 1, title: 'v1' },
  relatedMergeRequests: [],
  can: CAN_ALL,
  ...given,
});

const event = { kind: 'event', type: 'closed', actor: 'bob', createdAt: null };
const PROJECT = { host: 'git.example.test', nameWithOwner: 'g/p' };

/** One page of the notes; the issue comes with the first. */
const answer = (nextPage: number | null, issue?: unknown, items: unknown[] = [event]) => ({ ok: true, ...PROJECT, issue, timeline: { items, totalCount: 2, nextPage } });

const answering = (issue: unknown, items?: unknown[]): FakeLink => createFakeLink({ 'get-gitlab-issue': answer(null, issue, items) });

const side = (read: IssueRead, name: string) => {
  const found = read.sides.find((one) => one.name === name);
  assert.ok(found);
  return found;
};

test('the choices are labels by name, people by id and milestones by id', async () => {
  const link = createFakeLink({ 'get-gitlab-issue-candidates': { ok: true, kind: 'labels', items: [{ id: '1', name: 'bug' }] } });
  assert.deepEqual(await gitlabIssues.options(link, REF, 'labels'), [{ id: 'bug', title: 'bug' }]);
  link.answer('get-gitlab-issue-candidates', { ok: true, kind: 'users', items: [{ id: 'u1', login: 'ann' }] });
  assert.deepEqual(await gitlabIssues.options(link, REF, 'users'), [{ id: 'u1', title: 'ann' }]);
  link.answer('get-gitlab-issue-candidates', { ok: true, kind: 'milestones', items: [{ id: 'm1', title: 'v1' }] });
  assert.deepEqual(await gitlabIssues.options(link, REF, 'milestones'), [{ id: 'm1', title: 'v1' }]);
  link.answer('get-gitlab-issue-candidates', { ok: false });
  await assert.rejects(gitlabIssues.options(link, REF, 'labels'), /The list could not be read\./);
});

test('labels go by what changes, assignees as the whole set and a milestone as the one chosen', async () => {
  const read = await gitlabIssues.read(answering(head()), REF, 7, 1);
  const labels = side(read, 'Labels');
  assert.equal(labels.change(['ui', 'bug']), null);
  assert.deepEqual(labels.change(['bug', 'ui', 'new']), { kind: 'labels', number: 7, add: ['new'], remove: [] });
  assert.deepEqual(labels.change(['bug']), { kind: 'labels', number: 7, add: [], remove: ['ui'] });
  const assignees = side(read, 'Assignees');
  assert.equal(assignees.change(['u2', 'u1']), null);
  assert.deepEqual(assignees.change(['u1']), { kind: 'assignees', number: 7, assigneeIds: ['u1'] });
  assert.deepEqual(assignees.change(['u1', 'u3']), { kind: 'assignees', number: 7, assigneeIds: ['u1', 'u3'] });
  const milestone = side(read, 'Milestone');
  assert.equal(milestone.change(['m1']), null);
  assert.deepEqual(milestone.change(['m2']), { kind: 'milestone', number: 7, milestoneId: 'm2' });
  assert.deepEqual(milestone.change([]), { kind: 'milestone', number: 7 });
  assert.ok(read.start);
  assert.equal(read.start.itemText, 'g/p#7');
  assert.match(read.start.prompt, /glab issue view 7 --repo git\.example\.test\/g\/p/);
  assert.deepEqual([read.facts, read.related, read.locked], [[], [], '']);
});

test('the description and a note offer what the account may do with each', async () => {
  // An award that is not one of the menu's keeps its name.
  const other = note({ id: '32', author: 'ann', can: { update: false, delete: false, react: false }, reactions: [{ name: 'party', count: 1, mine: false, mineId: null, users: [] }] });
  const read = await gitlabIssues.read(answering(head(), [note(), other, event]), REF, 7, 1);
  const first = read.messages.get('description');
  assert.ok(first);
  assert.deepEqual(first.edit?.('New'), { kind: 'body', number: 7, body: 'New' });
  assert.equal(first.remove, null);
  assert.deepEqual(first.reactions[0]?.change, { kind: 'react', number: 7, name: 'thumbsup' });
  const one = read.messages.get('m31');
  assert.ok(one);
  assert.deepEqual(one.edit?.('x'), { kind: 'comment-edit', number: 7, noteId: 31, body: 'x' });
  assert.deepEqual(one.remove, { kind: 'comment-delete', number: 7, noteId: 31 });
  assert.deepEqual(one.pictures, [{ url: 'https://git.example.test/g/p/uploads/x/a.png', alt: 'a', own: 'git.example.test' }]);
  assert.deepEqual(one.reactions.find((each) => each.mine)?.change, { kind: 'unreact', number: 7, awardId: 9, noteId: 31 });
  assert.deepEqual(one.reactions[0]?.change, { kind: 'react', number: 7, name: 'thumbsup', noteId: 31 });
  const two = read.messages.get('m32');
  assert.deepEqual([two?.edit, two?.remove, two?.reactions], [null, null, []]);
  const shown = read.entries.map((entry) => (entry.kind === 'comment' ? `${entry.reactions}|${entry.marks}` : entry.kind));
  assert.deepEqual(shown, ['❤️ 2|', ':party: 1| · Author', 'event']);
});

test('the sidebar says the weight and the confidential mark, and the merge requests that mention it', async () => {
  const related = [
    { number: 3, title: 'Fix', url: 'https://git.example.test/g/p/-/merge_requests/3', state: 'opened', draft: true, author: 'bob' },
    { number: 4, title: 'Else', url: 'https://git.example.test/g/other/-/merge_requests/4', state: 'merged', draft: false, author: 'bob' },
  ];
  const read = await gitlabIssues.read(answering(head({ weight: 5, confidential: true, locked: true, relatedMergeRequests: related })), REF, 7, 1);
  assert.deepEqual(read.facts, ['Weight: 5', "Confidential: only the project's members can see it"]);
  assert.equal(read.locked, "This discussion is locked: only the project's members can comment.");
  assert.deepEqual(
    read.related.map((one) => [one.number, one.state, one.here]),
    [
      [3, 'opened, draft', true],
      [4, 'merged', false],
    ],
  );
});

test('an answer that names no project starts nothing and opens no merge request here', async () => {
  const related = [{ number: 3, title: 'Fix', url: 'https://git.example.test/g/p/-/merge_requests/3', state: 'opened', draft: false, author: 'bob' }];
  const link = createFakeLink({ 'get-gitlab-issue': { ok: true, issue: head({ relatedMergeRequests: related }), timeline: { items: [note()], totalCount: 1, nextPage: null } } });
  const read = await gitlabIssues.read(link, REF, 7, 1);
  assert.equal(read.start, null);
  assert.equal(read.related[0]?.here, false);
  assert.deepEqual(read.messages.get('m31')?.pictures, []);
});

test('an issue with no milestone has none chosen', async () => {
  const read = await gitlabIssues.read(answering(head({ milestone: null })), REF, 7, 1);
  assert.deepEqual(side(read, 'Milestone').chosen, []);
});

test('an open issue is closed, a closed one reopened, when the account may', async () => {
  const open = await gitlabIssues.read(answering(head()), REF, 7, 1);
  assert.deepEqual(open.states, [{ confirm: 'Close', title: 'Close issue', text: 'It is closed. It can be reopened.', destructive: true, params: { kind: 'close', number: 7 } }]);
  assert.deepEqual(open.comment?.('Hi'), { kind: 'comment', number: 7, body: 'Hi' });
  assert.deepEqual(open.title?.('New'), { kind: 'title', number: 7, title: 'New' });
  const closed = await gitlabIssues.read(answering(head({ state: 'CLOSED' })), REF, 7, 1);
  assert.deepEqual(closed.states, [{ confirm: 'Reopen', title: 'Reopen issue', text: 'It is open again.', destructive: false, params: { kind: 'reopen', number: 7 } }]);
  const none = await gitlabIssues.read(answering(head({ can: CAN_NOTHING })), REF, 7, 1);
  assert.deepEqual([none.states, none.sides, none.actions], [[], [], []]);
  assert.equal(none.comment, null);
  assert.equal(none.title, null);
  assert.equal(none.messages.get('description')?.edit, null);
});

test('the due date, the confidential mark, the lock and deleting are asked as the desktop asks them', async () => {
  const read = await gitlabIssues.read(answering(head({ dueDate: '2030-05-01' })), REF, 7, 1);
  const [due, hide, lock, remove] = read.actions;
  assert.deepEqual([due?.title, hide?.title, lock?.title, remove?.title, remove?.gone], ['Due date…', 'Confidentiality: turn on', 'Lock discussion', 'Delete issue…', true]);
  const { dialogs, asked, notices } = scriptedDialogs([null, '2030-05-01', '', ' 2030-06-02 ', 'soon', '2030-13-40', false, true]);
  assert.equal(await due?.ask(dialogs), null);
  assert.equal(await due?.ask(dialogs), null);
  assert.deepEqual(await due?.ask(dialogs), { kind: 'due-date', number: 7 });
  assert.deepEqual(await due?.ask(dialogs), { kind: 'due-date', number: 7, dueDate: '2030-06-02' });
  assert.equal(await due?.ask(dialogs), null);
  assert.equal(await due?.ask(dialogs), null);
  assert.equal(notices.length, 2);
  assert.equal(asked[0]?.initial, '2030-05-01');
  assert.deepEqual(await hide?.ask(dialogs), { kind: 'confidential', number: 7, confidential: true });
  assert.deepEqual(await lock?.ask(dialogs), { kind: 'lock', number: 7 });
  assert.equal(await remove?.ask(dialogs), null);
  assert.deepEqual(await remove?.ask(dialogs), { kind: 'delete', number: 7, confirmed: true });
  assert.equal(asked.at(-1)?.text, 'Delete issue #7? It goes from GitLab for good, with its comments.');
});

test('a locked and confidential issue is unlocked and made public', async () => {
  const read = await gitlabIssues.read(answering(head({ locked: true, confidential: true })), REF, 7, 1);
  const [due, show, unlock] = read.actions;
  const { dialogs, asked } = scriptedDialogs([null]);
  await due?.ask(dialogs);
  assert.equal(asked[0]?.initial, '');
  assert.deepEqual([show?.title, unlock?.title], ['Confidentiality: turn off', 'Unlock discussion']);
  assert.deepEqual(await show?.ask(dialogs), { kind: 'confidential', number: 7, confidential: false });
  assert.deepEqual(await unlock?.ask(dialogs), { kind: 'unlock', number: 7 });
});

test('the notes are read a page at a time, and the issue is the one of the first', async () => {
  const link = createFakeLink({ 'get-gitlab-issue': (_project: unknown, _folder: unknown, options: { page: number }) => (options.page === 1 ? answer(2, head()) : answer(null)) });
  const read = await gitlabIssues.read(link, REF, 7, 3);
  assert.equal(read.page.title, 'Broken');
  assert.equal(read.entries.length, 2);
  assert.equal(read.hasMore, false);
  assert.equal(link.callsOf('get-gitlab-issue').length, 2);
  const first = await gitlabIssues.read(link, REF, 7, 1);
  assert.equal(first.hasMore, true);
});

test('an issue that does not come is an error', async () => {
  const link = createFakeLink({ 'get-gitlab-issue': answer(null) });
  await assert.rejects(gitlabIssues.read(link, REF, 7, 1), /The issue could not be read\./);
  link.answer('get-gitlab-issue', { ok: false, error: 'Not found.' });
  await assert.rejects(gitlabIssues.read(link, REF, 7, 1), /Not found\./);
});

test('a change, the templates and a new issue go by their methods', async () => {
  const link = createFakeLink({ 'edit-gitlab-issue': { ok: true }, 'get-gitlab-issue-templates': { ok: true, templates: [{ name: 'Bug', title: '', about: '', body: '' }] } });
  assert.deepEqual(await gitlabIssues.edit(link, { ...REF, remote: 'fork' }, { kind: 'reopen', number: 7 }), { ok: true });
  assert.deepEqual(link.callsOf('edit-gitlab-issue'), [['p1', '/work/repo', { remote: 'fork', kind: 'reopen', number: 7 }]]);
  const { templates, create } = await gitlabIssues.templates(link, REF);
  assert.equal(templates.length, 1);
  const draft = { title: 'T', body: 'B', labels: ['bug'], assignees: ['4'], milestone: '', confidential: false };
  assert.deepEqual(create(draft), { kind: 'create', title: 'T', body: 'B', labels: ['bug'], assigneeIds: ['4'] });
  assert.deepEqual(create({ ...draft, milestone: '2', confidential: true }), { kind: 'create', title: 'T', body: 'B', labels: ['bug'], assigneeIds: ['4'], milestoneId: '2', confidential: true });
  assert.equal(gitlabIssues.created({ result: { iid: 12 } }), 12);
  assert.equal(gitlabIssues.created({ ok: true }), 0);
  link.answer('get-gitlab-issue-templates', { ok: true });
  assert.deepEqual((await gitlabIssues.templates(link, REF)).templates, []);
  link.answer('get-gitlab-issue-templates', { ok: false });
  await assert.rejects(gitlabIssues.templates(link, REF), /The templates could not be read\./);
});

test('past the first page of the choices a name is asked and searched', async () => {
  const answer = (_project: unknown, _folder: unknown, asked: { query?: string }) => ({ ok: true, kind: 'users', totalCount: 101, items: asked.query ? [{ id: 'u9', login: 'zed' }] : [{ id: 'u1', login: 'ann' }] });
  const link = createFakeLink({ 'get-gitlab-issue-candidates': answer });
  const titles = async (name?: () => Promise<string | null>) => (await gitlabIssues.options(link, REF, 'users', name)).map((one) => one.title);
  assert.deepEqual(await titles(() => Promise.resolve(' ze ')), ['zed']);
  assert.deepEqual(await titles(() => Promise.resolve('  ')), ['ann']);
  assert.deepEqual(await titles(() => Promise.resolve(null)), ['ann']);
  assert.deepEqual(await titles(), ['ann']);
});

test('the chosen of the sidebar are named, and a quote of an internal note says what it is', async () => {
  const read = await gitlabIssues.read(answering(head(), [note({ internal: true })]), REF, 7, 1);
  assert.deepEqual(side(read, 'Assignees').held, [
    { id: 'u1', title: 'ann' },
    { id: 'u2', title: 'bob' },
  ]);
  assert.deepEqual(side(read, 'Milestone').held, [{ id: 'm1', title: 'v1' }]);
  assert.match(read.messages.get('m31')?.quoteNote ?? '', /internal note, and your comment is not internal/);
  assert.equal(read.messages.get('description')?.quoteNote, '');
});
