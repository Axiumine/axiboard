// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitLab's search and filter menus (src/views/gitlab/issue-filter.ts, issue-start.ts), with dialogs that answer from a script.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { defaultFilter, type GitlabIssueFilter } from '../../../../src/common/gitlab-issue-filter';
import { gitlabFilter } from '../../../src/views/gitlab/issue-filter';
import { createFakeLink, type FakeLink } from '../../support/fake-link';
import { REF, scriptedDialogs, type Said } from '../../support/forges';

const DONE = '\u0000done';

const CANDIDATES: Record<string, unknown> = {
  labels: {
    ok: true,
    kind: 'labels',
    items: [
      { id: '1', name: 'bug' },
      { id: '2', name: 'type::a' },
    ],
  },
  users: { ok: true, kind: 'users', items: [{ id: 'u1', login: 'ann' }] },
  milestones: { ok: true, kind: 'milestones', items: [{ id: 'm1', title: 'v1' }] },
};

const link = (): FakeLink => createFakeLink({ 'get-gitlab-issue-candidates': (_project: unknown, _folder: unknown, asked: { kind: string }) => CANDIDATES[asked.kind] });

const filterWith = (given: Partial<GitlabIssueFilter> = {}) => gitlabFilter({ ...defaultFilter(), ...given });

/** The filter the menus make with these answers, and what was asked. */
async function chosen(given: Partial<GitlabIssueFilter>, answers: readonly Said[]) {
  const { dialogs, asked } = scriptedDialogs(answers);
  const next = await filterWith(given).choose(link(), REF, dialogs);
  const filter: unknown = next ? JSON.parse(next.key) : null;
  return { filter, asked };
}

const changed = (change: Partial<GitlabIssueFilter>) => ({ ...defaultFilter(), ...change });

test('a list is a numbered page, with the remotes and what a session on a row is about', async () => {
  const row = { number: 1, title: 'One', url: 'https://git.example.test/g/p/-/issues/1', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [], confidential: false, milestone: { id: 'm1', number: 1, title: 'v1' } };
  const answering = createFakeLink({ 'get-gitlab-issues': { ok: true, items: [row], nextPage: 2, openCount: 1, closedCount: 0, remote: 'origin', host: 'git.example.test', nameWithOwner: 'g/p', remotes: [{ name: 'origin', slug: 'g/p' }] } });
  const listing = await filterWith().list(answering, REF, null);
  assert.equal(listing.items[0]?.milestone, 'v1');
  assert.equal(listing.items[0].start?.itemText, 'g/p#1');
  assert.equal(listing.next, 2);
  assert.equal(listing.counts, '1 open, 0 closed');
  assert.deepEqual(listing.remotes, [{ name: 'origin', host: 'git.example.test', slug: 'g/p' }]);
  assert.deepEqual(answering.callsOf('get-gitlab-issues'), [['p1', '/work/repo', { filter: defaultFilter(), page: 1 }]]);
});

test('a list may name no project, no host and no remotes, and a failure is said', async () => {
  const row = { number: 1, title: 'One', url: '', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [], confidential: false, milestone: null };
  const answering = createFakeLink({ 'get-gitlab-issues': { ok: true, items: [row], nextPage: null, remotes: [{ name: 'origin', slug: 'g/p' }] } });
  const listing = await filterWith().list(answering, REF, 3);
  assert.deepEqual(listing.remotes, [{ name: 'origin', host: '', slug: 'g/p' }]);
  assert.deepEqual([listing.items[0]?.start, listing.items[0]?.milestone], [null, '']);
  answering.answer('get-gitlab-issues', { ok: true, items: [], nextPage: null });
  assert.equal((await filterWith().list(answering, REF, null)).remotes, undefined);
  answering.answer('get-gitlab-issues', { ok: false });
  await assert.rejects(filterWith().list(answering, REF, null), /The issues could not be read\./);
});

test('what narrows the list is said in words, and the tabs keep it', () => {
  assert.equal(filterWith().shown, '');
  assert.equal(filterWith({ state: 'closed' }).shown, '');
  const all = filterWith({ search: 'crash', author: 'ann', assignee: 'bob', labels: ['bug', 'ui'], milestone: 'v1', confidential: 'only', sort: 'title-asc' });
  assert.equal(all.shown, 'Filter: "crash" · Author ann · Labels bug, ui · Milestones v1 · Assignees bob · Confidential Confidential issues · Sort Title');
  assert.equal(all.withState('all').state, 'all');
  assert.equal(all.withState('all').shown, all.shown);
  assert.deepEqual(JSON.parse(all.withState('closed').cleared().key), changed({ state: 'closed' }));
});

test('the search is the words written, checked as the engine checks them', async () => {
  const { dialogs, asked, notices } = scriptedDialogs([null, '  crash ', 'x'.repeat(201)]);
  const filter = filterWith({ search: 'old' });
  assert.equal(await filter.search(dialogs), null);
  const next = await filter.search(dialogs);
  assert.deepEqual(JSON.parse(String(next?.key)), changed({ search: 'crash' }));
  assert.equal(await filter.search(dialogs), null);
  assert.equal(asked[0]?.initial, 'old');
  assert.equal(notices.length, 1);
});

test('the menus are the desktop’s, with Clear filter where there is something to clear', async () => {
  const plain = await chosen({}, [null]);
  assert.deepEqual(plain.asked[0]?.titles, ['Author', 'Labels', 'Milestones', 'Assignees', 'Confidential', 'Sort']);
  assert.equal(plain.filter, null);
  const narrowed = await chosen({ author: 'ann', state: 'closed' }, ['clear']);
  assert.equal(narrowed.asked[0]?.titles?.at(-1), 'Clear filter');
  assert.deepEqual(narrowed.filter, changed({ state: 'closed' }));
});

test('people and milestones are chosen, with nobody, anybody and none', async () => {
  const author = await chosen({ author: 'zed' }, ['author', 'ann']);
  assert.deepEqual(author.asked[1]?.titles, ['Any author', 'zed', 'ann']);
  assert.deepEqual(author.filter, changed({ author: 'ann' }));
  const assignee = await chosen({}, ['assignee', 'None']);
  assert.deepEqual(assignee.asked[1]?.titles, ['Any assignee', 'Assigned to nobody', 'Assigned to anyone', 'ann']);
  assert.deepEqual(assignee.filter, changed({ assignee: 'None' }));
  const milestone = await chosen({}, ['milestone', 'v1']);
  assert.deepEqual(milestone.asked[1]?.titles, ['Any milestone', 'Issues with no milestone', 'Issues with a milestone', 'v1']);
  assert.deepEqual(milestone.filter, changed({ milestone: 'v1' }));
  assert.equal((await chosen({}, ['author', null])).filter, null);
});

test('the labels are ticked, scoped ones with any value of their scope', async () => {
  const labels = await chosen({ labels: ['old'] }, ['label', 'type::*', DONE]);
  assert.deepEqual(labels.asked[1]?.titles?.slice(1), ['[ ] type::*', '[x] old', '[ ] bug', '[ ] type::a']);
  assert.deepEqual(labels.filter, changed({ labels: ['old', 'type::*'] }));
  assert.equal((await chosen({}, ['label', null])).filter, null);
});

test('confidential and the sort are one of their own', async () => {
  assert.deepEqual((await chosen({}, ['confidential', 'only'])).filter, changed({ confidential: 'only' }));
  assert.equal((await chosen({}, ['confidential', null])).filter, null);
  assert.deepEqual((await chosen({}, ['sort', 'due_date-asc'])).filter, changed({ sort: 'due_date-asc' }));
  assert.equal((await chosen({}, ['sort', null])).filter, null);
});

test('a list of candidates that cannot be read is said', async () => {
  const { dialogs } = scriptedDialogs(['author']);
  const broken = createFakeLink({ 'get-gitlab-issue-candidates': { ok: false } });
  await assert.rejects(filterWith().choose(broken, REF, dialogs), /The list could not be read\./);
});

test('past the first page of the labels a name is asked and searched', async () => {
  const answer = (_project: unknown, _folder: unknown, asked: { query?: string }) => ({ ok: true, kind: 'labels', totalCount: 101, items: [{ id: '1', name: asked.query ?? 'bug' }] });
  const many = createFakeLink({ 'get-gitlab-issue-candidates': answer });
  const ticked = async (answers: readonly Said[]) => {
    const { dialogs, asked } = scriptedDialogs(answers);
    const next = await filterWith().choose(many, REF, dialogs);
    return { next: next?.shown ?? null, titles: asked.at(-1)?.titles?.slice(1) };
  };
  assert.deepEqual((await ticked(['label', ' far ', 'far', DONE])).next, 'Filter: Labels far');
  assert.deepEqual((await ticked(['label', '', null])).titles, ['[ ] bug']);
  assert.equal((await ticked(['label', null])).next, null);
});
