// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// GitHub's search and filter menus (src/views/github/issue-filter.ts, issue-start.ts), with dialogs that answer from a script.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { githubFilter } from '../../../src/views/github/issue-filter';
import { githubStart } from '../../../src/views/github/issue-start';
import { createFakeLink } from '../../support/fake-link';
import { REF, scriptedDialogs, type Said } from '../../support/forges';

const CANDIDATES = [{ id: '1', login: 'ann' }, { id: '2', name: 'bug' }, { id: '3', title: 'v1' }, { id: '4' }];

const link = () => createFakeLink({ 'get-issue-candidates': { ok: true, items: CANDIDATES } });

/** The filter the menus make of `query` with these answers, and what was asked. */
async function chosen(query: string, answers: readonly Said[]) {
  const { dialogs, asked } = scriptedDialogs(answers);
  const next = await githubFilter(query).choose(link(), REF, dialogs);
  return { next: next?.key ?? null, asked };
}

test('a list is a page of the search, with the cursor of the next, and what a session on a row is about', async () => {
  const row = { number: 1, title: 'One', url: 'https://github.example.test/o/r/issues/1', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [], milestone: { number: 1, title: 'v1' } };
  const answering = createFakeLink({ 'get-issues': { ok: true, items: [row], hasNextPage: true, endCursor: 'c1', openCount: 1, closedCount: 2, remote: 'origin', remotes: [] } });
  const listing = await githubFilter('is:closed').list(answering, REF, 'c0');
  assert.equal(listing.items[0]?.title, 'One');
  assert.equal(listing.items[0].milestone, 'v1');
  assert.equal(listing.items[0].start?.itemText, 'o/r#1');
  assert.equal(listing.next, 'c1');
  assert.equal(listing.counts, '1 open, 2 closed');
  assert.equal(listing.remote, 'origin');
  assert.deepEqual(answering.callsOf('get-issues'), [['p1', '/work/repo', { query: 'is:closed', after: 'c0' }]]);
});

test('a list with no more pages, or no cursor, has no next one, and a failure is said', async () => {
  const answering = createFakeLink({ 'get-issues': { ok: true, hasNextPage: true } });
  const listing = await githubFilter('is:open').list(answering, { ...REF, remote: 'fork' }, 2);
  assert.deepEqual([listing.items, listing.next], [[], null]);
  assert.deepEqual(answering.callsOf('get-issues')[0]?.[2], { remote: 'fork', query: 'is:open', after: null });
  answering.answer('get-issues', { ok: true, endCursor: 'c9' });
  assert.equal((await githubFilter('').list(answering, REF, null)).next, null);
  answering.answer('get-issues', { ok: false });
  await assert.rejects(githubFilter('').list(answering, REF, null), /The issues could not be read\./);
});

test('the state is the one of the query, the tabs set it and Clear filter goes back to the open ones', () => {
  assert.equal(githubFilter('is:open').state, 'opened');
  assert.equal(githubFilter('is:closed').state, 'closed');
  assert.equal(githubFilter('label:bug').state, 'all');
  assert.equal(githubFilter('is:open').shown, '');
  assert.equal(githubFilter('is:open label:bug').shown, 'Search: is:open label:bug');
  assert.equal(githubFilter('is:open').withState('closed').key, 'is:closed');
  assert.equal(githubFilter('is:open label:bug').withState('all').key, 'label:bug');
  assert.equal(githubFilter('label:bug').withState('opened').key, 'is:open label:bug');
  assert.equal(githubFilter('label:bug').cleared().key, 'is:open');
});

test('the search is the words written, as GitHub takes them', async () => {
  const { dialogs, asked, notices } = scriptedDialogs([null, '  is:open crash ', 'x'.repeat(301)]);
  const filter = githubFilter('is:open');
  assert.equal(await filter.search(dialogs), null);
  assert.equal((await filter.search(dialogs))?.key, 'is:open crash');
  assert.equal(await filter.search(dialogs), null);
  assert.equal(asked[0]?.initial, 'is:open');
  assert.equal(notices.length, 1);
});

test('the menus are the desktop’s, with Clear filter where there is something to clear', async () => {
  const plain = await chosen('is:open', [null]);
  assert.deepEqual(plain.asked[0]?.titles, ['Author', 'Labels', 'Milestones', 'Assignees', 'Sort']);
  assert.equal(plain.next, null);
  const narrowed = await chosen('is:open author:ann', ['clear']);
  assert.equal(narrowed.asked[0]?.titles?.at(-1), 'Clear filter');
  assert.equal(narrowed.next, 'is:open');
});

test('an author, an assignee and a milestone are chosen from the repository', async () => {
  const author = await chosen('is:open', ['author', 'ann']);
  assert.deepEqual(author.asked[1]?.titles, ['Any author', 'ann', 'bug', 'v1']);
  assert.equal(author.next, 'is:open author:ann');
  assert.equal((await chosen('is:open', ['assignee', 'none'])).next, 'is:open no:assignee');
  const milestone = await chosen('is:open milestone:v0', ['milestone', '']);
  assert.equal(milestone.asked[1]?.initial, 'v0');
  assert.equal(milestone.next, 'is:open');
  assert.equal((await chosen('is:open', ['author', null])).next, null);
});

test('the labels are ticked, the ones the query names too', async () => {
  const labels = await chosen('is:open label:old', ['label', 'bug', '\u0000done']);
  assert.equal(labels.next, 'is:open label:old label:bug');
  assert.equal((await chosen('is:open', ['label', null])).next, null);
});

test('the sort is one of GitHub’s, the newest by default', async () => {
  assert.equal((await chosen('is:open', ['sort', 'updated-desc'])).next, 'is:open sort:updated-desc');
  assert.equal((await chosen('is:open sort:updated-desc', ['sort', 'created-desc'])).next, 'is:open');
  assert.equal((await chosen('is:open', ['sort', null])).next, null);
});

test('a list of candidates that cannot be read is said', async () => {
  const { dialogs } = scriptedDialogs(['author']);
  const broken = createFakeLink({ 'get-issue-candidates': { ok: false } });
  await assert.rejects(githubFilter('is:open').choose(broken, REF, dialogs), /The list could not be read\./);
  const empty = createFakeLink({ 'get-issue-candidates': { ok: true } });
  const again = scriptedDialogs(['author', '']);
  assert.equal((await githubFilter('is:open').choose(empty, REF, again.dialogs))?.key, 'is:open');
});

test('an address that names no repository starts nothing', () => {
  assert.equal(githubStart({ number: 1, title: 'x', url: 'https://example.test/odd' }, '/work/repo'), null);
});

test('past the first page of the labels a name is asked and searched', async () => {
  const answer = (_project: unknown, _folder: unknown, asked: { query?: string }) => ({ ok: true, totalCount: 101, items: [{ id: '1', name: asked.query ?? 'bug' }] });
  const many = createFakeLink({ 'get-issue-candidates': answer });
  const ticked = async (answers: readonly Said[]) => {
    const { dialogs, asked } = scriptedDialogs(answers);
    const next = await githubFilter('is:open').choose(many, REF, dialogs);
    return { next: next?.key ?? null, titles: asked.at(-1)?.titles?.slice(1) };
  };
  assert.equal((await ticked(['label', ' far ', 'far', '\u0000done'])).next, 'is:open label:far');
  assert.deepEqual((await ticked(['label', '', null])).titles, ['[ ] bug']);
  assert.equal((await ticked(['label', null])).next, null);
});

test('a row with no milestone has none', async () => {
  const row = { number: 2, title: 'Two', url: 'https://github.example.test/o/r/issues/2', state: 'OPEN', author: 'ann', createdAt: null, updatedAt: null, comments: 0, assignees: [], labels: [], milestone: null };
  const answering = createFakeLink({ 'get-issues': { ok: true, items: [row], hasNextPage: false } });
  assert.equal((await githubFilter('is:open').list(answering, REF, null)).items[0]?.milestone, '');
});
