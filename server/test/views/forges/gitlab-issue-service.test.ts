// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's issues for the issue pages (src/views/gitlab/issue-service.ts).
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { IssueRead } from '../../../src/views/forges/issue-service';
import { gitlabIssues } from '../../../src/views/gitlab/issue-service';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF } from '../../support/forges';

const CAN_ALL = { update: true, close: true, reopen: true, react: true, write: true, delete: false, comment: true };
const CAN_NOTHING = { update: false, close: false, reopen: false, react: false, write: false, delete: false, comment: false };

const head = (given: Record<string, unknown> = {}) => ({
  number: 7,
  title: 'Broken',
  url: 'https://example.test/issues/7',
  state: 'OPEN',
  locked: false,
  confidential: false,
  createdAt: null,
  dueDate: null,
  reference: '#7',
  message: { author: 'ann', body: 'Text' },
  labels: [
    { id: '1', name: 'bug' },
    { id: '2', name: 'ui' },
  ],
  assignees: [
    { id: 'u1', login: 'ann' },
    { id: 'u2', login: 'bob' },
  ],
  milestone: { id: 'm1', number: 1, title: 'v1' },
  can: CAN_ALL,
  ...given,
});

const event = { kind: 'event', type: 'closed', actor: 'bob', createdAt: null };

/** One page of the notes; the issue comes with the first. */
const answer = (nextPage: number | null, issue?: unknown) => ({ ok: true, issue, timeline: { items: [event], totalCount: 2, nextPage } });

const answering = (issue: unknown): FakeLink => createFakeLink({ 'get-gitlab-issue': answer(null, issue) });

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
  assert.deepEqual(none.states, []);
  assert.deepEqual(none.sides, []);
  assert.equal(none.comment, null);
  assert.equal(none.title, null);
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

test('a list is a numbered page, and the remotes are named with their host', async () => {
  const row = { number: 1, title: 'One', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [], confidential: false };
  const link = createFakeLink({ 'get-gitlab-issues': { ok: true, items: [row], nextPage: 2, openCount: 1, closedCount: 0, remote: 'origin', host: 'git.example.test', remotes: [{ name: 'origin', host: 'git.example.test', slug: 'ann/tool' }] } });
  const listing = await gitlabIssues.list(link, REF, 'opened', null);
  assert.equal(listing.items[0]?.title, 'One');
  assert.equal(listing.next, 2);
  assert.equal(listing.counts, '1 open, 0 closed');
  assert.deepEqual(listing.remotes, [{ name: 'origin', host: 'git.example.test', slug: 'ann/tool' }]);
  assert.deepEqual(link.callsOf('get-gitlab-issues'), [['p1', '/work/repo', { filter: { state: 'opened' }, page: 1 }]]);
});

test('a list may name no host and no remotes', async () => {
  const link = createFakeLink({ 'get-gitlab-issues': { ok: true, items: [], nextPage: null, remotes: [{ name: 'origin', slug: 'ann/tool' }] } });
  assert.deepEqual((await gitlabIssues.list(link, REF, 'all', 3)).remotes, [{ name: 'origin', host: '', slug: 'ann/tool' }]);
  assert.deepEqual(link.callsOf('get-gitlab-issues')[0]?.[2], { filter: { state: 'all' }, page: 3 });
  link.answer('get-gitlab-issues', { ok: true, items: [], nextPage: null });
  assert.equal((await gitlabIssues.list(link, REF, 'all', null)).remotes, undefined);
  link.answer('get-gitlab-issues', { ok: false });
  await assert.rejects(gitlabIssues.list(link, REF, 'all', null), /The issues could not be read\./);
});

test('a change and the templates go by their methods', async () => {
  const link = createFakeLink({ 'edit-gitlab-issue': { ok: true }, 'get-gitlab-issue-templates': { ok: true, templates: [{ name: 'Bug', title: '', about: '', body: '' }] } });
  assert.deepEqual(await gitlabIssues.edit(link, { ...REF, remote: 'fork' }, { kind: 'reopen', number: 7 }), { ok: true });
  assert.deepEqual(link.callsOf('edit-gitlab-issue'), [['p1', '/work/repo', { remote: 'fork', kind: 'reopen', number: 7 }]]);
  const { templates, create } = await gitlabIssues.templates(link, REF);
  assert.equal(templates.length, 1);
  assert.deepEqual(create({ title: 'T', body: 'B', labels: ['bug'] }), { kind: 'create', title: 'T', body: 'B', labels: ['bug'] });
  link.answer('get-gitlab-issue-templates', { ok: true });
  assert.deepEqual((await gitlabIssues.templates(link, REF)).templates, []);
  link.answer('get-gitlab-issue-templates', { ok: false });
  await assert.rejects(gitlabIssues.templates(link, REF), /The templates could not be read\./);
});
