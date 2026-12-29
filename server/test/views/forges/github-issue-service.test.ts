// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's issues for the issue pages (src/views/github/issue-service.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubIssues } from '../../../src/views/github/issue-service';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';

const CAN_ALL = { update: true, close: true, reopen: true, react: true, label: true, delete: false, write: true };
const CAN_NOTHING = { update: false, close: false, reopen: false, react: false, label: false, delete: false, write: false };

const head = (given: Record<string, unknown> = {}) => ({
  id: 'I1',
  number: 7,
  title: 'Broken',
  url: 'https://example.test/issues/7',
  state: 'OPEN',
  stateReason: null,
  locked: false,
  lockReason: null,
  pinned: false,
  createdAt: null,
  closedAt: null,
  message: null,
  commentCount: 0,
  labels: [{ id: 'L1', name: 'bug', color: 'ff0000', description: '' }],
  assignees: [{ id: 'U1', login: 'ann', name: 'Ann', avatar: null }],
  milestone: { id: 'M1', number: 1, title: 'v1', dueOn: null, state: 'OPEN' },
  participants: { totalCount: 0, items: [] },
  can: CAN_ALL,
  ...given,
});

const event = { kind: 'event', type: 'pinned', actor: 'bob', createdAt: null };
const timeline = (endCursor: string | null) => ({ items: [event], totalCount: 2, hasNextPage: endCursor !== null, endCursor });

/** An issue whose timeline has two pages. */
const twoPages = (): FakeLink => createFakeLink({ 'get-issue': (_project: unknown, _folder: unknown, options: { after: string | null }) => (options.after === null ? { ok: true, issue: head(), timeline: timeline('c1') } : { ok: true, timeline: timeline(null) }) });

const side = (read: Awaited<ReturnType<typeof githubIssues.read>>, name: string) => {
  const found = read.sides.find((one) => one.name === name);
  assert.ok(found);
  return found;
};

test('a list is a page of a search, with the cursor of the next', async () => {
  const row = { number: 1, title: 'One', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [] };
  const link = createFakeLink({ 'get-issues': { ok: true, items: [row], hasNextPage: true, endCursor: 'c1', openCount: 1, closedCount: 2, remote: 'origin', remotes: [] } });
  const listing = await githubIssues.list(link, REF, 'closed', 'c0');
  assert.equal(listing.items[0]?.title, 'One');
  assert.equal(listing.next, 'c1');
  assert.equal(listing.counts, '1 open, 2 closed');
  assert.equal(listing.remote, 'origin');
  assert.deepEqual(link.callsOf('get-issues'), [['p1', '/work/repo', { query: 'is:closed', after: 'c0' }]]);
});

test('a list with no more pages, or no cursor, has no next one', async () => {
  const link = createFakeLink({ 'get-issues': { ok: true, hasNextPage: true } });
  const listing = await githubIssues.list(link, { ...REF, remote: 'fork' }, 'opened', 2);
  assert.deepEqual(listing.items, []);
  assert.equal(listing.next, null);
  assert.deepEqual(link.callsOf('get-issues')[0]?.[2], { remote: 'fork', query: 'is:open', after: null });
  link.answer('get-issues', { ok: true, endCursor: 'c9' });
  assert.equal((await githubIssues.list(link, REF, 'all', null)).next, null);
  link.answer('get-issues', { ok: false });
  await assert.rejects(githubIssues.list(link, REF, 'all', null), /The issues could not be read\./);
});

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
});

test('a locked issue of someone else offers nothing', async () => {
  const link = createFakeLink({ 'get-issue': { ok: true, issue: head({ locked: true, milestone: null, can: CAN_NOTHING }) } });
  const read = await githubIssues.read(link, REF, 7, 2);
  assert.equal(read.comment, null);
  assert.equal(read.title, null);
  assert.deepEqual(read.sides, []);
  assert.deepEqual(read.states, []);
  assert.deepEqual(read.entries, []);
  assert.equal(read.hasMore, false);
});

test('an issue with no milestone has none chosen', async () => {
  const link = createFakeLink({ 'get-issue': { ok: true, issue: head({ milestone: null }) } });
  const milestone = side(await githubIssues.read(link, REF, 7, 1), 'Milestone');
  assert.deepEqual(milestone.chosen, []);
  assert.equal(milestone.change([]), null);
});

test('an issue that does not come is an error', async () => {
  const link = createFakeLink({ 'get-issue': { ok: true } });
  await assert.rejects(githubIssues.read(link, REF, 7, 1), /The issue could not be read\./);
  link.answer('get-issue', { ok: false, error: 'Not found.' });
  await assert.rejects(githubIssues.read(link, REF, 7, 1), /Not found\./);
});

test('a change, the choices and the templates go by their methods', async () => {
  const link = createFakeLink({
    'edit-issue': { ok: true },
    'get-issue-candidates': {
      ok: true,
      items: [{ id: '1', name: 'bug' }, { id: '2', login: 'ann' }, { id: '3', title: 'v1' }, { id: '4' }],
    },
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
  assert.deepEqual(create({ title: 'T', body: 'B', labels: ['1'] }), { kind: 'create', repositoryId: 'R1', title: 'T', body: 'B', labelIds: ['1'] });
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
