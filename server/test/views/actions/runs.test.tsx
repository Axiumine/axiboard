// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The list of workflow runs: its rows, the menus of a run, the filters, the pages and the keys.
import type { Workflow } from '@axiboard/shared/remote/dto-actions';
import assert from 'node:assert/strict';
import { test, type TestContext } from 'node:test';
import { isRecord } from '../../../src/ui/record';
import { RunsPage, type RunsPlaces } from '../../../src/views/github/actions-runs';
import { createFakeLink, type Answers } from '../../support/fake-link';
import { REF, repoOf } from '../../support/forges';
import { asked, choose, confirm, copies, hides, isAsking, mount, notices, pickId, shows, titles, write } from './drive';
import { run, runsAnswer, workflow, workflowsAnswer } from './fixtures';

const RUNS = [run(), run({ id: 12, number: 8, title: 'Add a flag', conclusion: 'failure' })];
const WORKFLOWS = [workflow(), workflow({ id: 6, name: 'Release', file: 'release.yml', state: 'disabled_manually' })];
const never = () => new Promise(() => undefined);

const answers = (over: Answers = {}): Answers => ({
  'get-actions-runs': runsAnswer(RUNS),
  'get-actions-workflows': workflowsAnswer(WORKFLOWS),
  'edit-actions': { ok: true, kind: 'disable', message: 'Done' },
  ...over,
});

interface Shown {
  readonly focused?: boolean;
  readonly remote?: string;
}

async function page(t: TestContext, given: Answers = answers(), { focused = true, remote }: Shown = {}) {
  const went: unknown[][] = [];
  const places: RunsPlaces = {
    file: (path, ref) => went.push(['file', path, ref]),
    run: (runId) => went.push(['run', runId]),
    dispatch: (one: Workflow) => went.push(['dispatch', one.id]),
    manage: (name) => went.push(['manage', name]),
  };
  const link = createFakeLink(given);
  const repo = repoOf({ ref: { ...REF, remote } });
  const screen = await mount(t, <RunsPage repo={repo} focused={focused} places={places} />, link);
  const lastQuery = () => link.callsOf('get-actions-runs').at(-1)?.[2];
  return { screen, link, went, lastQuery };
}

test('before anything is read, only what needs no answer works', async (t) => {
  const { screen, went } = await page(t, answers({ 'get-actions-runs': never, 'get-actions-workflows': never }));
  const said = notices(t, screen);
  await shows(screen, 'All workflows', 'Loading…');
  await screen.press('.', 'w');
  assert.equal(isAsking(screen), false);
  await screen.press('d');
  assert.deepEqual(said, ['Choose a workflow first: w.']);
  await screen.press('m');
  assert.deepEqual(titles(screen), ['Pending jobs', 'Caches', 'Deployments', 'Runners']);
  await choose(screen, 'Caches');
  assert.deepEqual(went, [['manage', 'caches']]);
});

test('the runs show, open, and have their menu; r reads them again', async (t) => {
  const { screen, link, went } = await page(t, answers({ 'get-actions-runs': runsAnswer(RUNS, { notice: 'Only the newest are searched.' }) }));
  await shows(screen, '2 workflow runs · Only the newest are searched.', 'Fix the parser', 'Add a flag', 'CI #8');
  await screen.press('return', 'down', '.');
  assert.equal(asked(screen, 'pick').title, 'CI #8');
  await choose(screen, 'View workflow file');
  assert.deepEqual(went, [
    ['run', 11],
    ['file', '.github/workflows/ci.yml', 'abcdef1234567890'],
  ]);
  await screen.press('r');
  assert.equal(link.callsOf('get-actions-runs').length, 2);
});

test('the pages of Management are a key away', async (t) => {
  const { screen, went } = await page(t);
  for (const title of ['Pending jobs', 'Runners', 'Deployments']) {
    await screen.press('m');
    await choose(screen, title);
  }
  assert.deepEqual(
    went.map((one) => one[1]),
    ['pending', 'runners', 'deployments'],
  );
});

test('the filter sets the status, takes words and is cleared', async (t) => {
  const { screen, lastQuery } = await page(t);
  await screen.press('f');
  assert.deepEqual(titles(screen), ['Filter by event', 'Filter by status', 'Filter by branch', 'Filter by actor', 'Search']);
  await choose(screen, 'Filter by status');
  await pickId(screen, null);
  await screen.press('f');
  await choose(screen, 'Filter by status');
  await pickId(screen, 'failure');
  await shows(screen, 'All workflows · is:failure', '2 workflow run results');
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: 'is:failure' });
  await screen.press('f');
  await choose(screen, 'Search');
  await write(screen, null);
  await screen.press('f');
  await choose(screen, 'Search');
  await write(screen, '  branch:main ');
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: 'branch:main' });
  await screen.press('f');
  await choose(screen, 'Clear filter');
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: '' });
  await screen.press('f');
  await pickId(screen, null);
  assert.equal(isAsking(screen), false);
});

test('one workflow can be chosen, run, and then all of them again', async (t) => {
  const { screen, went, lastQuery } = await page(t);
  await screen.press('w');
  await pickId(screen, null);
  await screen.press('w');
  await choose(screen, 'CI');
  assert.deepEqual(lastQuery(), { workflowId: 5, page: 1, perPage: 25, query: '' });
  await screen.press('d');
  assert.deepEqual(went, [['dispatch', 5]]);
  await screen.press('w');
  await choose(screen, 'All workflows');
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: '' });
});

test('a workflow has its file and its badge, and is disabled and enabled again', async (t) => {
  const { screen, link, went } = await page(t);
  const copied = copies(t, screen);
  await screen.press('w');
  await choose(screen, 'CI');
  await screen.press('m');
  await choose(screen, 'View workflow file');
  assert.deepEqual(went, [['file', '.github/workflows/ci.yml', 'main']]);
  await screen.press('m');
  await choose(screen, 'Create status badge');
  await write(screen, ' dev ');
  await choose(screen, 'push');
  assert.match(copied[0] ?? '', /ci\.yml\/badge\.svg\?branch=dev&event=push/);
  await screen.press('m');
  await choose(screen, 'Create status badge');
  await write(screen, null);
  await screen.press('m');
  await choose(screen, 'Create status badge');
  await write(screen, '');
  await pickId(screen, null);
  assert.equal(copied.length, 1);
  await screen.press('m');
  await choose(screen, 'Disable workflow');
  link.answer('get-actions-workflows', workflowsAnswer([workflow({ state: 'disabled_manually' })]));
  await confirm(screen);
  await screen.press('m');
  await choose(screen, 'Enable workflow');
  assert.deepEqual(
    link.callsOf('edit-actions').map((call) => call[2]),
    [
      { kind: 'disable', workflowId: 5 },
      { kind: 'enable', workflowId: 5 },
    ],
  );
});

test('without the right to write a workflow is only read, at HEAD when there is no default branch', async (t) => {
  const { screen, went } = await page(t, answers({ 'get-actions-workflows': workflowsAnswer(WORKFLOWS, { canWrite: false, defaultBranch: null }) }));
  const copied = copies(t, screen);
  await screen.press('w');
  await choose(screen, 'CI');
  await screen.press('m');
  assert.equal(titles(screen).includes('Disable workflow'), false);
  await choose(screen, 'View workflow file');
  assert.deepEqual(went, [['file', '.github/workflows/ci.yml', 'HEAD']]);
  await screen.press('m');
  await choose(screen, 'Create status badge');
  await write(screen, '');
  await choose(screen, 'Default');
  assert.match(copied[0] ?? '', /ci\.yml\/badge\.svg\)/);
});

test('the runs come a page at a time', async (t) => {
  const paged = (_project: unknown, _folder: unknown, params: unknown) => runsAnswer(RUNS, { total: 40, page: isRecord(params) ? Number(params['page']) : 1 });
  const { screen, link, lastQuery } = await page(t, answers({ 'get-actions-runs': paged }));
  await screen.press('[', ']');
  await shows(screen, 'page 2');
  assert.deepEqual(lastQuery(), { page: 2, perPage: 25, query: '' });
  await screen.press(']');
  assert.equal(link.callsOf('get-actions-runs').length, 2);
  await screen.press('[');
  await hides(screen, 'page 2');
});

test('an empty list and a failure say so, and offer no menu', async (t) => {
  const empty = await page(t, answers({ 'get-actions-runs': runsAnswer([]) }));
  await shows(empty.screen, 'No workflow runs.');
  await empty.screen.press('.');
  assert.equal(isAsking(empty.screen), false);
  const failed = await page(t, answers({ 'get-actions-runs': { ok: false }, 'get-actions-workflows': { ok: false } }));
  await shows(failed.screen, 'Error: GitHub Actions could not be read');
});

test('a chosen remote goes with every question', async (t) => {
  const { lastQuery } = await page(t, answers(), { remote: 'upstream' });
  assert.deepEqual(lastQuery(), { remote: 'upstream', page: 1, perPage: 25, query: '' });
});

test('without the keyboard no key works', async (t) => {
  const { screen, went } = await page(t, answers(), { focused: false });
  await screen.press('return', '.', 'm');
  assert.equal(isAsking(screen), false);
  assert.deepEqual(went, []);
});

const FORM = {
  ok: true,
  workflow: workflow(),
  ref: 'main',
  defaultBranch: 'main',
  canWrite: true,
  fields: [],
  environments: [],
  events: ['push', 'schedule'],
  schedule: [
    { cron: '0 1 * * *', timezone: 'UTC' },
    { cron: '0 2 * * *', timezone: '' },
  ],
  available: true,
  reason: '',
};

test("a workflow's page says its schedule and that it can be run, and offers its events for the badge", async (t) => {
  const { screen, link } = await page(t, answers({ 'get-actions-dispatch-form': FORM }));
  await screen.press('w');
  await choose(screen, 'CI');
  await shows(screen, 'ci.yml', 'workflow_dispatch event trigger. (d runs it)', 'Runs on a schedule: 0 1 * * * (UTC), 0 2 * * *');
  assert.deepEqual(link.callsOf('get-actions-dispatch-form')[0]?.[2], { workflowId: 5 });
  await screen.press('m');
  await choose(screen, 'Create status badge');
  await write(screen, '');
  assert.deepEqual(titles(screen), ['Default', 'push', 'schedule']);
});

const OFF: readonly (readonly [Partial<Workflow>, string])[] = [
  [{ state: 'disabled_manually' }, 'This workflow was disabled manually. (m enables it)'],
  [{ state: 'disabled_fork' }, 'Workflows are disabled in this fork.'],
  [{ state: 'disabled_inactivity' }, 'at least 60 days'],
];

test('a disabled workflow says why', async (t) => {
  for (const [over, why] of OFF) {
    const { screen } = await page(t, answers({ 'get-actions-workflows': workflowsAnswer([workflow(over)]), 'get-actions-dispatch-form': FORM }));
    await screen.press('w');
    await choose(screen, 'CI');
    await shows(screen, why);
    await hides(screen, 'd runs it');
  }
});

test('a workflow GitHub runs itself has no file to read, and one that cannot be changed no way to be enabled', async (t) => {
  const own = workflow({ dynamic: true, state: 'disabled_manually' });
  const { screen, link } = await page(t, answers({ 'get-actions-workflows': workflowsAnswer([own], { canWrite: false }) }));
  await screen.press('w');
  await choose(screen, 'CI');
  await shows(screen, 'Run by GitHub', 'This workflow was disabled manually.');
  await hides(screen, 'm enables it');
  assert.equal(link.callsOf('get-actions-dispatch-form').length, 0);
});

test('the pages that stay on GitHub and the lockfile give their address', async (t) => {
  const { screen } = await page(t, answers({ 'get-actions-workflows': { ...workflowsAnswer(WORKFLOWS), lockfile: true } }));
  const copied = copies(t, screen);
  for (const title of ['Attestations', 'Usage metrics', 'Performance metrics', 'Lockfile']) {
    await screen.press('m');
    await choose(screen, title);
  }
  assert.deepEqual(copied, ['https://example.test/acme/widgets/attestations', 'https://example.test/acme/widgets/actions/metrics/usage', 'https://example.test/acme/widgets/actions/metrics/performance', 'https://example.test/acme/widgets/blob/main/.github/workflows/actions.lock']);
});

test('the lockfile of a repository with no default branch is at HEAD', async (t) => {
  const { screen } = await page(t, answers({ 'get-actions-workflows': { ...workflowsAnswer(WORKFLOWS, { defaultBranch: null }), lockfile: true } }));
  const copied = copies(t, screen);
  await screen.press('m');
  await choose(screen, 'Lockfile');
  assert.deepEqual(copied, ['https://example.test/acme/widgets/blob/HEAD/.github/workflows/actions.lock']);
});

const FILTERS: readonly (readonly [string, string, string])[] = [
  ['Filter by event', 'push', 'event:push'],
  ['Filter by actor', 'ann', 'actor:ann'],
];

test('event and actor are chosen from their menus, and cleared', async (t) => {
  const { screen, lastQuery } = await page(t);
  for (const [title, value, query] of FILTERS) {
    await screen.press('f');
    await choose(screen, title);
    await choose(screen, value);
    assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query });
    await screen.press('f');
    await choose(screen, title);
    await choose(screen, 'Clear this filter');
    assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: '' });
  }
});

test('a login that none of the runs has can be written', async (t) => {
  const { screen, lastQuery } = await page(t);
  await screen.press('f');
  await choose(screen, 'Filter by actor');
  const pick = asked(screen, 'pick');
  assert.deepEqual(pick.typed?.(' bo '), { id: 'bo', title: 'bo' });
  assert.equal(pick.typed('  '), null);
  await pickId(screen, 'bo');
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: 'actor:bo' });
});

test('a branch is found by its name and chosen', async (t) => {
  const { screen, link, lastQuery } = await page(t, answers({ 'get-actions-refs': { ok: true, defaultBranch: 'main', branches: ['main', 'dev'], tags: [] } }));
  await screen.press('f');
  await choose(screen, 'Filter by branch');
  await write(screen, null);
  await screen.press('f');
  await choose(screen, 'Filter by branch');
  await write(screen, ' de ');
  await choose(screen, 'dev');
  assert.deepEqual(link.callsOf('get-actions-refs').at(-1)?.[2], { query: 'de' });
  assert.deepEqual(lastQuery(), { page: 1, perPage: 25, query: 'branch:dev' });
  await screen.press('f');
  await choose(screen, 'Filter by branch');
  await write(screen, '');
  assert.deepEqual(link.callsOf('get-actions-refs').at(-1)?.[2], {});
  await pickId(screen, null);
});

test('branches that cannot be read are said', async (t) => {
  const { screen } = await page(t, answers({ 'get-actions-refs': { ok: false } }));
  const said = notices(t, screen);
  await screen.press('f');
  await choose(screen, 'Filter by branch');
  await write(screen, '');
  assert.equal(said.at(-1), 'The branches could not be read.');
});

test('a nearly used GitHub budget is said over the list', async (t) => {
  const { screen } = await page(t, answers({ 'get-actions-runs': { ...runsAnswer(RUNS), rate: { limit: 5000, remaining: 4, resetAt: null } } }));
  await shows(screen, '4 requests left');
});
