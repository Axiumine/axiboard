// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's issues for the issue pages (src/views/github/issue-service.ts, issue-actions.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubIssues } from '../../../src/views/github/issue-service';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF, scriptedDialogs } from '../../support/forges';

const CAN_ALL = { update: true, close: true, reopen: true, react: true, label: true, delete: true, write: true };
const CAN_NOTHING = { update: false, close: false, reopen: false, react: false, label: false, delete: false, write: false };

const URL_OF = 'https://github.example.test/o/r/issues/7';

const comment = (given: Record<string, unknown> = {}) => ({
  kind: 'comment',
  id: 'C1',
  url: `${URL_OF}#c1`,
  author: 'bob',
  avatar: null,
  association: 'MEMBER',
  body: 'Same',
  bodyHtml: '<p><img src="https://pictures.example.test/a.png" alt="a"></p>',
  createdAt: null,
  editedAt: null,
  mine: false,
  can: { update: true, delete: true, minimize: true, react: true },
  minimized: null,
  reactions: [{ content: 'HEART', count: 2, mine: true }],
  ...given,
});

const head = (given: Record<string, unknown> = {}) => ({
  id: 'I1',
  number: 7,
  title: 'Broken',
  url: URL_OF,
  state: 'OPEN',
  stateReason: null,
  locked: false,
  lockReason: null,
  pinned: false,
  createdAt: null,
  closedAt: null,
  message: comment({ id: 'I1', kind: 'description', author: 'ann', association: 'NONE', url: URL_OF, bodyHtml: '' }),
  commentCount: 0,
  labels: [{ id: 'L1', name: 'bug', color: 'ff0000', description: '' }],
  assignees: [{ id: 'U1', login: 'ann', name: 'Ann', avatar: null }],
  milestone: { id: 'M1', number: 1, title: 'v1', dueOn: null, state: 'OPEN' },
  participants: { totalCount: 3, items: [{ login: 'ann' }, { login: 'bob' }] },
  can: CAN_ALL,
  ...given,
});

const event = { kind: 'event', type: 'pinned', actor: 'bob', createdAt: null };
const timeline = (endCursor: string | null, items: unknown[] = [event]) => ({ items, totalCount: 2, hasNextPage: endCursor !== null, endCursor });

/** An issue whose timeline has two pages. */
const twoPages = (): FakeLink => createFakeLink({ 'get-issue': (_project: unknown, _folder: unknown, options: { after: string | null }) => (options.after === null ? { ok: true, issue: head(), timeline: timeline('c1') } : { ok: true, timeline: timeline(null) }) });

const reading = (issue: unknown, items: unknown[] = []): FakeLink => createFakeLink({ 'get-issue': { ok: true, issue, timeline: timeline(null, items) } });

const side = (read: Awaited<ReturnType<typeof githubIssues.read>>, name: string) => {
  const found = read.sides.find((one) => one.name === name);
  assert.ok(found);
  return found;
};

test('an issue is read with as many pages of its timeline as asked', async () => {
  const link = twoPages();
  const read = await githubIssues.read(link, REF, 7, 3);
  assert.equal(read.page.number, 7);
  assert.equal(read.entries.length, 2);
  assert.equal(read.hasMore, false);
  assert.equal(link.callsOf('get-issue').length, 2);
  const first = await githubIssues.read(twoPages(), REF, 7, 1);
  assert.equal(first.entries.length, 1);
  assert.equal(first.hasMore, true);
});

test('what the account may do is the change to send', async () => {
  const read = await githubIssues.read(twoPages(), REF, 7, 1);
  assert.deepEqual(read.comment?.('Hi'), { kind: 'comment', issueId: 'I1', body: 'Hi' });
  assert.deepEqual(read.title?.('New'), { kind: 'title', issueId: 'I1', title: 'New' });
  assert.equal(read.states.length, 2);
  const labels = side(read, 'Labels');
  assert.equal(labels.change(['L1']), null);
  assert.deepEqual(labels.change(['L1', 'L2']), { kind: 'labels', issueId: 'I1', add: ['L2'], remove: [] });
  assert.deepEqual(side(read, 'Assignees').change([]), { kind: 'assignees', issueId: 'I1', add: [], remove: ['U1'] });
  const milestone = side(read, 'Milestone');
  assert.equal(milestone.change(['M1']), null);
  assert.deepEqual(milestone.change(['M2']), { kind: 'milestone', issueId: 'I1', milestoneId: 'M2' });
  assert.deepEqual(milestone.change([]), { kind: 'milestone', issueId: 'I1' });
  assert.deepEqual(read.facts, ['Participants: ann, bob (3 in all)']);
  assert.equal(read.locked, '');
  assert.ok(read.start);
  assert.deepEqual(read.start.factory, { folder: REF.folder, number: 7 });
  assert.equal(read.start.itemText, 'o/r#7');
  assert.match(read.start.prompt, /^Work on GitHub issue #7 of o\/r: "Broken"\./);
});

test('the description and a comment offer what the account may do with each', async () => {
  const hidden = comment({ id: 'C2', minimized: 'off-topic', can: { update: false, delete: false, minimize: true, react: false } });
  const read = await githubIssues.read(reading(head(), [comment(), hidden, event]), REF, 7, 1);
  const description = read.messages.get('description');
  assert.ok(description);
  assert.deepEqual(description.edit?.('New text'), { kind: 'body', issueId: 'I1', body: 'New text' });
  assert.deepEqual([description.remove, description.hide, description.show], [null, null, null]);
  const first = read.messages.get('mC1');
  assert.ok(first);
  assert.deepEqual(first.edit?.('x'), { kind: 'comment-edit', type: 'issue', id: 'C1', body: 'x' });
  assert.deepEqual(first.remove, { kind: 'comment-delete', type: 'issue', id: 'C1' });
  assert.deepEqual(first.hide?.('SPAM'), { kind: 'comment-hide', id: 'C1', reason: 'SPAM' });
  assert.deepEqual(first.pictures, [{ url: 'https://pictures.example.test/a.png', alt: 'a' }]);
  assert.deepEqual(first.reactions.find((one) => one.mine)?.change, { kind: 'unreact', subjectId: 'C1', content: 'HEART' });
  assert.deepEqual(first.reactions[0]?.change, { kind: 'react', subjectId: 'C1', content: 'THUMBS_UP' });
  const second = read.messages.get('mC2');
  assert.ok(second);
  assert.deepEqual([second.edit, second.remove, second.hide, second.reactions], [null, null, null, []]);
  assert.deepEqual(second.show, { kind: 'comment-unhide', id: 'C2' });
  assert.equal(second.hidden, 'off-topic');
  const marks = read.entries.map((entry) => (entry.kind === 'comment' ? entry.marks : ''));
  assert.deepEqual(marks, [' · Member', ' · Member', '']);
});

test('a comment of the author of the issue says so', async () => {
  const read = await githubIssues.read(reading(head(), [comment({ author: 'ann', association: 'NONE' })]), REF, 7, 1);
  assert.equal(read.entries[0]?.kind === 'comment' && read.entries[0].marks, ' · Author');
});

test('a locked issue of someone else offers nothing', async () => {
  const link = reading(head({ locked: true, lockReason: 'spam', milestone: null, message: null, participants: { totalCount: 0, items: [] }, url: 'https://example.test/odd', can: CAN_NOTHING }), [comment()]);
  const read = await githubIssues.read(link, REF, 7, 2);
  assert.equal(read.comment, null);
  assert.equal(read.locked, 'This conversation is locked as spam: only collaborators can comment.');
  assert.equal(read.title, null);
  assert.deepEqual([read.sides, read.states, read.actions, read.facts], [[], [], [], []]);
  assert.equal(read.messages.has('description'), false);
  assert.equal(read.start, null);
});

test('participants that are all named have no count', async () => {
  const read = await githubIssues.read(reading(head({ participants: { totalCount: 1, items: [{ login: 'ann' }] } })), REF, 7, 1);
  assert.deepEqual(read.facts, ['Participants: ann']);
});

test('an issue with no milestone has none chosen', async () => {
  const milestone = side(await githubIssues.read(reading(head({ milestone: null })), REF, 7, 1), 'Milestone');
  assert.deepEqual(milestone.chosen, []);
  assert.equal(milestone.change([]), null);
});

test('an issue that does not come is an error', async () => {
  const link = createFakeLink({ 'get-issue': { ok: true } });
  await assert.rejects(githubIssues.read(link, REF, 7, 1), /The issue could not be read\./);
  link.answer('get-issue', { ok: false, error: 'Not found.' });
  await assert.rejects(githubIssues.read(link, REF, 7, 1), /Not found\./);
});

test('an admin locks with a reason or none, pins and deletes after a yes', async () => {
  const read = await githubIssues.read(reading(head()), REF, 7, 1);
  const [lock, pin, remove] = read.actions;
  assert.deepEqual([lock?.title, pin?.title, remove?.title, remove?.gone], ['Lock conversation…', 'Pin issue', 'Delete issue…', true]);
  const { dialogs, asked } = scriptedDialogs(['SPAM', '', null, false, true]);
  assert.deepEqual(await lock?.ask(dialogs), { kind: 'lock', issueId: 'I1', reason: 'SPAM' });
  assert.deepEqual(await lock?.ask(dialogs), { kind: 'lock', issueId: 'I1' });
  assert.equal(await lock?.ask(dialogs), null);
  assert.deepEqual(asked[0]?.titles, ['Off topic', 'Resolved', 'Spam', 'Too heated', 'No reason']);
  assert.deepEqual(await pin?.ask(dialogs), { kind: 'pin', issueId: 'I1' });
  assert.equal(await remove?.ask(dialogs), null);
  assert.deepEqual(await remove?.ask(dialogs), { kind: 'delete', issueId: 'I1', confirmed: true });
  assert.equal(asked.at(-1)?.text, 'Delete issue #7? It goes from GitHub for good, with its comments.');
});

test('a locked and pinned issue is unlocked and unpinned', async () => {
  const read = await githubIssues.read(reading(head({ locked: true, pinned: true })), REF, 7, 1);
  const [unlock, unpin] = read.actions;
  assert.deepEqual([unlock?.title, unpin?.title], ['Unlock conversation', 'Unpin issue']);
  const { dialogs } = scriptedDialogs([]);
  assert.deepEqual(await unlock?.ask(dialogs), { kind: 'unlock', issueId: 'I1' });
  assert.deepEqual(await unpin?.ask(dialogs), { kind: 'unpin', issueId: 'I1' });
});

test('a change, the choices and the templates go by their methods', async () => {
  const link = createFakeLink({
    'edit-issue': { ok: true },
    'get-issue-candidates': { ok: true, items: [{ id: '1', name: 'bug' }, { id: '2', login: 'ann' }, { id: '3', title: 'v1' }, { id: '4' }] },
    'get-issue-templates': { ok: true, repoId: 'R1', templates: [{ name: 'Bug', title: '', about: '', body: '' }] },
  });
  assert.deepEqual(await githubIssues.edit(link, REF, { kind: 'reopen', issueId: 'I_7' }), { ok: true });
  assert.deepEqual(link.callsOf('edit-issue'), [['p1', '/work/repo', { kind: 'reopen', issueId: 'I_7' }]]);
  const options = await githubIssues.options(link, REF, 'labels');
  assert.deepEqual(
    options.map((one) => one.title),
    ['bug', 'ann', 'v1', '4'],
  );
  const { templates, create } = await githubIssues.templates(link, REF);
  assert.equal(templates.length, 1);
  const draft = { title: 'T', body: 'B', labels: ['1'], assignees: ['2'], milestone: '', confidential: false };
  assert.deepEqual(create(draft), { kind: 'create', repositoryId: 'R1', title: 'T', body: 'B', labelIds: ['1'], assigneeIds: ['2'] });
  assert.deepEqual(create({ ...draft, milestone: '3' }), { kind: 'create', repositoryId: 'R1', title: 'T', body: 'B', labelIds: ['1'], assigneeIds: ['2'], milestoneId: '3' });
});

test('the number of a new issue is the one the forge answers', () => {
  const answered = { result: { createIssue: { issue: { number: 31 } } } };
  assert.equal(githubIssues.created(answered), 31);
  assert.equal(githubIssues.created({ ok: true }), 0);
});

test('no choices and no templates are empty lists, and a failure is said', async () => {
  const link = createFakeLink({ 'get-issue-candidates': { ok: true }, 'get-issue-templates': { ok: true } });
  assert.deepEqual(await githubIssues.options(link, REF, 'users'), []);
  assert.deepEqual((await githubIssues.templates(link, REF)).templates, []);
  link.answer('get-issue-candidates', { ok: false });
  link.answer('get-issue-templates', { ok: false });
  await assert.rejects(githubIssues.options(link, REF, 'users'), /The list could not be read\./);
  await assert.rejects(githubIssues.templates(link, REF), /The templates could not be read\./);
});

test('people are offered by login, and past the first page a name is asked and searched', async () => {
  const answer = (_project: unknown, _folder: unknown, asked: { query?: string }) => ({ ok: true, totalCount: 3, items: asked.query ? [{ id: 'u3', login: 'carol', name: 'Carol C' }] : [{ id: 'u1', login: 'bob', name: '' }] });
  const link = createFakeLink({ 'get-issue-candidates': answer });
  const titles = async (name?: () => Promise<string | null>) => (await githubIssues.options(link, REF, 'users', name)).map((one) => one.title);
  assert.deepEqual(await titles(() => Promise.resolve(' car ')), ['carol']);
  assert.deepEqual(link.callsOf('get-issue-candidates').at(-1)?.[2], { kind: 'users', query: 'car' });
  assert.deepEqual(await titles(() => Promise.resolve(null)), ['bob']);
  assert.deepEqual(await titles(() => Promise.resolve('  ')), ['bob']);
  assert.deepEqual(await titles(), ['bob']);
});

test('an issue whose answer has no timeline has no entry', async () => {
  const read = await githubIssues.read(createFakeLink({ 'get-issue': { ok: true, issue: head() } }), REF, 7, 1);
  assert.deepEqual([read.entries, read.hasMore], [[], false]);
});
