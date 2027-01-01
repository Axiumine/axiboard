// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over a pull request's page and what its tabs lead to: conflicts, the factory, overlapping ones, a trial,
// the marks of a search, copying a commit and opening a check in Actions.
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import type { PullRequestHead } from '@axiboard/shared/remote/dto-review';
import { prParseSearch } from '@axiboard/shared/pulls-search-model';
import { PullChecks } from '../../../src/views/github/pull-checks';
import { PullCommits } from '../../../src/views/github/pull-commits';
import { AllFiles } from '../../../src/views/github/pull-all';
import { PullDetail, type PullLinks } from '../../../src/views/github/pull-detail';
import type { Answers, FakeLinkOptions } from '../../support/fake-link';
import { job, state } from '../../support/factory-data';
import { harness, REF, type Harnessed, type Said } from '../../support/forges';
import type { Rendered } from '../../support/render-view';
import { aCheck, aCommit, aFile, aHead, aRepo, contextOf, mount } from './pull-fixtures';

const talk = (head: PullRequestHead) => ({ ok: true, pr: head, threads: [], timeline: { items: [], totalCount: 0, hasNextPage: false, endCursor: null } });

const answersFor = (head: PullRequestHead, more: Answers): Answers => ({
  'get-pull-request-conversation': talk(head),
  'get-pull-requests': { ok: true, repo: aRepo(), items: [] },
  'get-pull-request-files': { ok: true, files: [aFile({ path: 'db/needle.sql' })] },
  'get-pull-request-viewed': { ok: true, viewed: {} },
  ...more,
});

interface Shown {
  readonly screen: Rendered;
  readonly h: Harnessed;
  readonly went: unknown[];
}

interface Asked {
  readonly head?: PullRequestHead;
  readonly said?: readonly Said[];
  readonly answers?: Answers;
  readonly options?: FakeLinkOptions;
  readonly search?: string;
}

async function show(t: TestContext, { head = aHead(), said = [], answers = {}, options = {}, search = '' }: Asked): Promise<Shown> {
  const h = harness(answersFor(head, answers), said, options);
  const went: unknown[] = [];
  const links: PullLinks = {
    review: () => undefined,
    commit: () => undefined,
    file: (file, files) => went.push(['file', file.path, files.length]),
    all: (files, marks) => {
      went.push(['all', files.length]);
      marks.set('db/needle.sql', true);
    },
    log: () => undefined,
    conflicts: (asked) => went.push(['conflicts', asked.number, asked.project, asked.base]),
    overlap: (found) => went.push(['overlap', found.items.length]),
  };
  const screen = await mount(t, <PullDetail repo={REF} number={5} focused links={links} search={prParseSearch(search)} />, h);
  return { screen, h, went };
}

test('a pull request with conflicts says so, shows them with x and asks an agent from the menu', async (t) => {
  const { screen, h, went } = await show(t, { head: aHead({ mergeable: 'CONFLICTING' }), said: ['6'] });
  assert.match(await screen.frame(), /This branch has conflicts with main · x shows them/);
  await screen.press('x');
  assert.deepEqual(went, [['conflicts', 5, 'o/r', 'main']]);
  await screen.press('.');
  assert.deepEqual(h.asked[0]?.titles?.slice(5, 7), ['Show conflicts', 'Resolve with an agent']);
  assert.equal(screen.place().viewId, 'sessions.new');
});

test('conflicts are not offered while the repository cannot be read', async (t) => {
  const { screen } = await show(t, { head: aHead({ mergeable: 'CONFLICTING' }), answers: { 'get-pull-requests': { ok: false, error: 'no' } } });
  assert.match(await screen.frame(), /Teach the thing/);
  assert.doesNotMatch(await screen.frame(), /x shows them/);
});

test('one the factory made names its job, and offers to open it, send feedback and reject', async (t) => {
  const made = job({ id: 'made', title: 'Add it', stage: 'pr-ready', folder: '/work/repo', prNumber: 5, hasWorktree: true });
  const answers: Answers = { 'get-factory-state': state({ jobs: [made] }), 'factory-action': { ok: true } };
  const { screen, h } = await show(t, { answers, said: ['5', '6', 'Make it blue', '7', 'Not wanted'] });
  assert.match(await screen.frame(), /Made by the factory for Add it · \. for its job/);
  await screen.press('.');
  assert.deepEqual(h.asked[0]?.titles?.slice(5, 8), ['Open the job', 'Send feedback', 'Reject']);
  assert.equal(screen.place().viewId, 'factory.main');
  await screen.press('.', '.');
  assert.equal(h.link.callsOf('factory-action').length, 2);
});

test('one closed without a merge can be kept as a trial, and others that share files are listed with w', async (t) => {
  const closed = aHead({ state: 'CLOSED', title: '' });
  const trial = await show(t, { head: closed, said: [null] });
  await trial.screen.press('.');
  assert.ok(trial.h.asked[0]?.titles?.includes('Save as a trial for…'));
  const found = { ok: true, incomplete: false, items: [{ number: 9, title: 'x', url: '', files: ['a'] }] };
  const shared = await show(t, { options: { computer: { 'get-overlapping-pulls': found } } });
  assert.match(await shared.screen.frame(), /1 open pull request changes the same files · w shows them/);
  await shared.screen.press('w');
  assert.deepEqual(shared.went, [['overlap', 1]]);
});

test('the words of a search are marked, and a opens every difference with the viewed marks', async (t) => {
  const answers: Answers = { 'edit-pull-request': { ok: true }, 'get-pull-request-conversation': talk(aHead({ body: 'a needle here' })) };
  const { screen, h, went } = await show(t, { answers, search: 'needle' });
  assert.match(await screen.frame(), /»/);
  await screen.press('right', 'right', 'right');
  assert.match(await screen.frame(), /» found by the search/);
  await screen.press('a');
  assert.deepEqual(went, [['all', 1]]);
  assert.deepEqual(h.link.callsOf('edit-pull-request')[0]?.[2], { kind: 'viewed', pullRequestId: 'PR_H', path: 'db/needle.sql' });
});

test('a comment is written in place of the page', async (t) => {
  const { screen, h } = await show(t, { answers: { 'edit-pull-request': { ok: true } } });
  await screen.press('c');
  const writing = await screen.frame();
  assert.match(writing, /Comment on #5/);
  assert.doesNotMatch(writing, /Teach the thing/);
  await screen.type('Good');
  await screen.press('ctrl+s');
  assert.deepEqual(h.link.callsOf('edit-pull-request')[0]?.[2], { kind: 'comment', pullRequestId: 'PR_H', body: 'Good' });
  assert.match(await screen.frame(), /Teach the thing/);
});

test('y copies the hash of a commit and shift+y its address', async (t) => {
  const h = harness({ 'get-pull-request-commits': { ok: true, commits: [aCommit({ url: '' })] } });
  const screen = await mount(t, <PullCommits repo={REF} number={1} focused onOpen={() => undefined} />, h);
  await screen.press('y', 'shift+y');
  assert.equal(h.notices.at(-1)?.text, 'GitHub gave no web address.');
});

test('a check of GitHub Actions opens its run in the Actions view', async (t) => {
  const checks = { ok: true, checks: [aCheck()] };
  const h = harness({ 'get-pull-request-checks': checks });
  const screen = await mount(t, <PullChecks context={contextOf(h)} number={1} focused onLog={() => undefined} />, h);
  await screen.press('a');
  assert.equal(screen.place().viewId, 'github.actions');
  assert.deepEqual(screen.place().target.focusOn, { run: '7' });
  const old = harness({ 'get-pull-request-checks': checks }, [null], { missing: ['get-actions-runs'] });
  const without = await mount(t, <PullChecks context={contextOf(old)} number={1} focused onLog={() => undefined} />, old);
  await without.press('return');
  assert.ok(!old.asked[0]?.titles?.includes('Open in Actions'));
  await without.press('a');
  assert.notEqual(without.place().viewId, 'github.actions');
});

test('a job of the factory that is over offers only to open it', async (t) => {
  const made = job({ id: 'made', title: 'Add it', stage: 'merged', folder: '/work/repo', prNumber: 5 });
  const { screen, h } = await show(t, { answers: { 'get-factory-state': state({ jobs: [made] }) }, said: [null] });
  await screen.press('.');
  const titles = h.asked[0]?.titles ?? [];
  assert.ok(titles.includes('Open the job'));
  assert.ok(!titles.includes('Send feedback'));
  assert.ok(!titles.includes('Reject'));
});

test('a file with no patch is read when it is opened among all differences, and an answer without text is said', async (t) => {
  const h = harness({ 'get-pull-request-file-diff': { ok: true } });
  const screen = await mount(t, <AllFiles files={[aFile({ path: 'two.ts', patch: null })]} repo={REF} of={{ number: 5 }} focused onText={() => undefined} />, h);
  await screen.press('return');
  assert.match(await screen.frame(), /Its text did not change\./);
});
