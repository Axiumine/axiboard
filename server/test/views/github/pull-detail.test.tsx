// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A pull request's page (pull-detail.tsx): its tabs, its keys and its menu.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PullRequestHead } from '@axiboard/shared/remote/dto-review';
import { asPull, PullDetail, type PullLinks } from '../../../src/views/github/pull-detail';
import type { Answers } from '../../support/fake-link';
import { harness, REF, type Harnessed, type Said } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { aCheck, aCommit, aFile, aHead, aRepo, editsOf, mount, COMMIT_OID } from './pull-fixtures';

const talk = (head: PullRequestHead) => ({ ok: true, pr: head, threads: [], timeline: { items: [], totalCount: 0, hasNextPage: false, endCursor: null } });

const answersFor = (head: PullRequestHead): Answers => ({
  'get-pull-request-conversation': talk(head),
  'get-pull-requests': { ok: true, repo: aRepo(), items: [] },
  'get-pull-request-commits': { ok: true, commits: [aCommit()] },
  'get-pull-request-checks': { ok: true, checks: [aCheck()] },
  'get-pull-request-files': { ok: true, files: [aFile()] },
  'get-pull-request-viewed': { ok: true, viewed: {} },
  'get-pull-request-candidates': { ok: true, items: [] },
  'edit-pull-request': { ok: true },
});

interface Shown {
  readonly screen: Rendered;
  readonly h: Harnessed;
  readonly went: unknown[];
}

async function show(t: TestContext, head = aHead(), said: readonly Said[] = []): Promise<Shown> {
  const h = harness(answersFor(head), said);
  const went: unknown[] = [];
  const links: PullLinks = {
    review: (context) => went.push(['review', context.head.number]),
    commit: (commit) => went.push(['commit', commit.oid]),
    file: (file) => went.push(['file', file.path]),
    all: (files) => went.push(['all', files.length]),
    log: (jobId, name) => went.push(['log', jobId, name]),
    conflicts: (asked) => went.push(['conflicts', asked.number, asked.project]),
    overlap: (found) => went.push(['overlap', found.items.length]),
  };
  const screen = await mount(t, <PullDetail repo={REF} number={5} focused links={links} />, h);
  return { screen, h, went };
}

test('each tab leads where it should, and a file is marked as viewed and back', async (t) => {
  const { screen, h, went } = await show(t);
  const frame = await screen.frame();
  assert.match(frame, /#5 Teach the thing/);
  assert.match(frame, /open · ann · feature → main/);

  await screen.press('v', 'right');
  assert.match(await screen.frame(), /0123abc Fix it/);
  await screen.press('return', 'right', 'l', 'right');
  assert.match(await screen.frame(), /1 file/);
  await screen.press('return');
  assert.deepEqual(went, [
    ['review', 5],
    ['commit', COMMIT_OID],
    ['log', 11, 'build'],
    ['file', 'a.ts'],
  ]);

  h.link.answer('get-pull-request-viewed', { ok: true, viewed: { 'a.ts': 'VIEWED' } });
  await screen.press('space');
  assert.match(await screen.frame(), /viewed/);
  await screen.press('space');
  assert.deepEqual(editsOf(h), [
    { kind: 'viewed', pullRequestId: 'PR_H', path: 'a.ts' },
    { kind: 'unviewed', pullRequestId: 'PR_H', path: 'a.ts' },
  ]);

  await screen.press('right');
  assert.match(await screen.frame(), /ann opened this/);
});

test('files that are none, and marks that cannot be read', async (t) => {
  const { screen, h } = await show(t);
  h.link.answer('get-pull-request-files', { ok: true });
  h.link.answer('get-pull-request-viewed', { ok: false });
  await screen.press('right', 'right', 'right');
  assert.match(await screen.frame(), /No files changed\./);
});

test('u updates a branch that is behind, and only then', async (t) => {
  const behind = await show(t, aHead({ mergeStateStatus: 'BEHIND' }), [null]);
  await behind.screen.press('u');
  assert.equal(behind.h.asked[0]?.title, 'Update branch');

  const fresh = await show(t);
  await fresh.screen.press('u');
  assert.equal(fresh.h.asked.length, 0);
  assert.ok(!fresh.screen.hints().some((hint) => hint.label === 'update branch'));
});

test('r reads the conversation again', async (t) => {
  const { screen, h } = await show(t);
  await screen.press('r');
  assert.equal(h.link.callsOf('get-pull-request-conversation').length, 2);
});

test('the menu of the page edits the title and the sidebar', async (t) => {
  const { screen, h } = await show(t, aHead(), ['1', null, '2', '3', '4']);
  await screen.press('.', '.', '.', '.');
  assert.deepEqual(h.asked[0]?.titles, ['Merge…', 'Edit title', 'Reviewers…', 'Assignees…', 'Labels…', 'Change base…', 'Convert to draft…', 'Close pull request…', 'Copy the address']);
  assert.equal(h.asked[1]?.title, 'Edit title');
  assert.deepEqual(
    h.link.callsOf('get-pull-request-candidates').map((params) => params[2]),
    [{ kind: 'users' }, { kind: 'users' }, { kind: 'labels' }],
  );
});

test('the menu leaves out what this account may not do', async (t) => {
  const can = { update: false, react: false, close: false, reopen: false, updateBranch: false, label: false, assign: false };
  const { screen, h } = await show(t, aHead({ can }), [null]);
  await screen.press('.');
  assert.deepEqual(h.asked[0]?.titles, ['Merge…', 'Reviewers…', 'Change base…', 'Convert to draft…', 'Close pull request…', 'Copy the address']);
});

test('the head of a page reads as a pull request of the list', () => {
  const pr = asPull(aHead({ mine: true }));
  assert.equal(pr.viewerDidAuthor, true);
  assert.equal(pr.closedAt, null);
  assert.equal(pr.head, 'feature');
});

test('while a message is read, left and right are its own and the tab stays', async (t) => {
  const { screen, h } = await show(t);
  await screen.press('tab', 'right');
  assert.equal(h.link.callsOf('get-pull-request-commits').length, 0);
  await screen.press('tab', 'right');
  assert.equal(h.link.callsOf('get-pull-request-commits').length, 1);
});
