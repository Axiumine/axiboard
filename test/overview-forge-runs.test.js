// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What runs in the repositories of a project, for its Overview (src/main/overview/readers/forge-runs.ts): the latest runs of
// GitHub Actions and of GitLab's pipelines, the last ones of the default branch, and the deployments.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { NOW, PROJECT, readTools, repoOn } = require('../testing/overview-reader-rig');
const paths = require('../testing/paths');

const { deploymentsReader, healthReader, runsReader } = require(paths.file('src/main/overview/readers/forge-runs'));

const APP = repoOn('github.com', 'acme/app');
const LIB = repoOn('github.com', 'acme/lib');
const SHOP = repoOn('gitlab.com', 'group/shop');
const forges = { github: [APP], gitlab: [SHOP] };
const read = async (reader, given) => {
  const made = readTools(given);
  const { value, ...rest } = await reader.read(PROJECT, made.tools);
  return { ...made, ...rest, parts: value?.parts };
};

const run = (id, more = {}) => ({
  id,
  number: id,
  workflow: 'CI',
  title: 'Fix\nit',
  branch: 'main',
  status: 'completed',
  conclusion: 'success',
  event: 'push',
  fromFork: false,
  createdAt: '2026-12-16T10:00:00Z',
  startedAt: '2026-12-16T10:01:00Z',
  updatedAt: '2026-12-16T10:03:00Z',
  ...more,
});
const pipeline = (id, status = 'success', more = {}) => ({ id, iid: id + 100, name: 'Build', status, branch: 'main', title: 'Fix it', startedAt: '2026-12-16T11:00:00Z', took: 60_000, ...more });
const RUNS = 'get-actions-runs';
const PIPELINES = 'get-gitlab-pipelines-brief';

test('the latest runs of both services, with the page of the tab for GitHub', async () => {
  const { parts, asked } = await read(runsReader, {
    repos: forges,
    maxAge: 60_000,
    answers: { [RUNS]: () => ({ ok: true, runs: [run(1), run(2, { status: 'in_progress', conclusion: null, startedAt: null })], total: 300 }), [PIPELINES]: () => ({ ok: true, items: [pipeline(3)], total: null }) },
  });
  assert.deepEqual(asked, [
    [RUNS, 'p1', APP.path, { workflowId: null, page: 1, perPage: 25, query: '', maxAge: 60_000 }],
    [PIPELINES, 'p1', SHOP.path, { ref: null, count: 25 }],
  ]);
  const { took, ...first } = parts[0].items[0];
  assert.deepEqual(first, { service: 'github', repoPath: APP.path, id: 1, number: 1, workflow: 'CI', title: 'Fix it', branch: 'main', verdict: 'passed', word: 'passed', startedAt: '2026-12-16T10:01:00Z' });
  assert.equal(took, 120_000);
  assert.deepEqual([parts[0].items[1].startedAt, parts[0].items[1].took, parts[0].total], ['2026-12-16T10:00:00Z', null, 300], 'one that runs has not taken its time yet');
  assert.deepEqual(parts[1].items[0], { service: 'gitlab', repoPath: SHOP.path, id: 3, number: 103, workflow: 'Build', title: 'Fix it', branch: 'main', verdict: 'passed', word: 'passed', startedAt: '2026-12-16T11:00:00Z', took: 60_000 });
});

test('every state of a run has a verdict and a word', async () => {
  const runs = [
    [['completed', 'success'], 'passed', 'passed'],
    [['completed', 'failure'], 'failed', 'failed'],
    [['completed', 'timed_out'], 'failed', 'timed out'],
    [['completed', 'cancelled'], 'none', 'cancelled'],
    [['completed', 'skipped'], 'none', 'skipped'],
    [['completed', 'neutral'], 'none', 'neutral'],
    [['completed', 'action_required'], 'waiting', 'action required'],
    [['in_progress', null], 'running', 'running'],
    [['queued', null], 'running', 'queued'],
    [['waiting', null], 'waiting', 'waiting'],
  ];
  const pipelines = [
    ['success', 'passed', 'passed'],
    ['failed', 'failed', 'failed'],
    ['canceled', 'none', 'cancelled'],
    ['canceling', 'none', 'cancelled'],
    ['skipped', 'none', 'skipped'],
    ['manual', 'waiting', 'manual'],
    ['running', 'running', 'running'],
    ['scheduled', 'running', 'scheduled'],
    ['created', 'running', 'queued'],
    ['pending', 'running', 'queued'],
    ['preparing', 'running', 'queued'],
    ['waiting_for_resource', 'running', 'queued'],
  ];
  const { parts } = await read(runsReader, {
    repos: forges,
    answers: { [RUNS]: () => ({ ok: true, runs: runs.map(([[status, conclusion]], at) => run(at, { status, conclusion })) }), [PIPELINES]: () => ({ ok: true, items: pipelines.map(([status], at) => pipeline(at, status)) }) },
  });
  const said = ({ items }) => items.map(({ verdict, word }) => [verdict, word]);
  assert.deepEqual(
    said(parts[0]),
    runs.map(([, ...expected]) => expected),
  );
  assert.deepEqual(
    said(parts[1]),
    pipelines.map(([, ...expected]) => expected),
  );
});

test('of many runs those that began last are given', async () => {
  const many = Array.from({ length: 70 }, (_, at) => pipeline(at, 'success', { startedAt: at === 5 ? null : new Date(NOW - at * 60_000).toISOString() }));
  const { parts } = await read(runsReader, { repos: { gitlab: [SHOP] }, answers: { [PIPELINES]: () => ({ ok: true, items: many, total: 900 }) } });
  assert.deepEqual([parts[0].items.length, parts[0].items.at(-1).id, parts[0].items.some(({ id }) => id === 5), parts[0].total], [60, 60, false, 900]);
});

const BRANCHES = 'get-actions-default-branches';
const LAB_BRANCH = 'get-gitlab-default-branch';

test("the health is that of the default branch: twenty runs of its own, not those of a fork's branch of the same name", async () => {
  const runs = [run(1, { fromFork: true }), run(2, { event: 'pull_request' }), run(3, { event: 'pull_request_target' }), ...Array.from({ length: 30 }, (_, at) => run(at + 4))];
  const { parts, asked } = await read(healthReader(), {
    repos: { github: [APP, LIB], gitlab: [SHOP] },
    answers: {
      [BRANCHES]: () => ({ ok: true, repos: { 'acme/app': { branch: 'release/v 2' }, 'acme/lib': { branch: '' } } }),
      [RUNS]: () => ({ ok: true, runs }),
      [LAB_BRANCH]: () => ({ ok: true, branch: 'trunk' }),
      [PIPELINES]: () => ({ ok: true, items: [pipeline(1, 'failed')] }),
    },
  });
  assert.deepEqual(
    asked.filter(([channel]) => channel === BRANCHES),
    [[BRANCHES, 'p1', APP.path, { host: 'github.com', slugs: ['acme/app', 'acme/lib'] }]],
    'one question for the branches of a server',
  );
  assert.deepEqual(asked.find(([channel]) => channel === RUNS)[3], { workflowId: null, page: 1, perPage: 40, query: 'branch:"release/v 2"', maxAge: 60_000 });
  assert.deepEqual(asked.find(([channel]) => channel === PIPELINES)[3], { ref: 'trunk', count: 20 });
  assert.deepEqual([parts[0].items[0].branch, parts[0].items[0].runs.length, parts[0].items[0].runs[0].id, parts[0].total], ['release/v 2', 20, 4, 1]);
  assert.deepEqual([parts[1].items, parts[1].total], [[], 0], 'one with nothing in it yet has no health');
  assert.deepEqual(
    parts[2].items.map(({ branch, runs: of }) => [branch, of.map(({ verdict }) => verdict)]),
    [['trunk', ['failed']]],
  );
});

test('the name of a default branch is asked once an hour, and again for a repository that had none', async () => {
  const reader = healthReader();
  let now = NOW;
  const names = { 'acme/app': { branch: 'main' }, 'acme/lib': { odd: true } };
  const asked = async () => {
    const made = readTools({
      repos: { github: [APP, LIB], gitlab: [SHOP] },
      now: () => now,
      answers: { [BRANCHES]: () => ({ ok: true, repos: names }), [RUNS]: () => ({ ok: true, runs: [] }), [LAB_BRANCH]: () => ({ ok: true, branch: '' }) },
    });
    await reader.read(PROJECT, made.tools);
    return made.asked
      .map(([channel, , folder]) => [channel, folder])
      .filter(([channel]) => channel !== RUNS)
      .toSorted();
  };
  assert.deepEqual(await asked(), [
    [BRANCHES, APP.path],
    [LAB_BRANCH, SHOP.path],
  ]);
  names['acme/lib'] = { branch: 'main' };
  assert.deepEqual(await asked(), [
    [BRANCHES, LIB.path],
    [LAB_BRANCH, SHOP.path],
  ]);
  now += 3_600_000 - 1;
  assert.deepEqual(await asked(), [[LAB_BRANCH, SHOP.path]]);
  now += 1;
  assert.deepEqual((await asked()).length, 2);
  now -= 7_200_000;
  assert.equal((await asked()).length, 2, 'the clock went back');
});

const deployment = (id, environment, state, more = {}) => ({ id, environment, state, ref: 'v1.2', sha: '0123456789abcdef', createdAt: `2026-12-16T${String(23 - id).padStart(2, '0')}:00:00Z`, actions: { runId: id * 10 }, ...more });

test('of each environment what is live, and over it what waits, runs or failed; what waits for a yes comes first', async () => {
  const deployments = [
    deployment(1, 'production', 'in_progress'),
    deployment(2, 'production', 'waiting', { ref: '', actions: null }),
    deployment(3, 'production', 'failure'),
    deployment(4, 'production', 'active'),
    deployment(5, 'production', 'inactive'),
    deployment(6, 'staging', 'inactive'),
    deployment(7, 'staging', 'active'),
    deployment(8, 'docs', 'error'),
    deployment(9, 'old', 'destroyed'),
    deployment(10, 'queue', 'queued'),
  ];
  const { parts, asked } = await read(deploymentsReader, { repos: forges, answers: { 'get-actions-deployments': () => ({ ok: true, deployments, environments: [{ name: 'production' }], hasNextPage: true }) } });
  assert.deepEqual(asked, [['get-actions-deployments', 'p1', APP.path, { maxAge: 60_000 }]], 'GitLab has none of these');
  assert.deepEqual(
    parts[0].items.map(({ id, state }) => [id, state]),
    [
      [1, 'running'],
      [2, 'waiting'],
      [4, 'live'],
      [7, 'live'],
      [8, 'failed'],
      [10, 'running'],
    ],
  );
  assert.deepEqual(parts[0].items[1], { repoPath: APP.path, id: 2, environment: 'production', version: '0123456', state: 'waiting', createdAt: '2026-12-16T21:00:00Z', runId: null });
  assert.deepEqual([parts[0].items[0].version, parts[0].items[0].runId, parts[0].total, parts[0].isCut], ['v1.2', 10, 6, undefined]);
});

test('an environment that the page left out makes the answer partial, and the first sixty begin with those that wait', async () => {
  const cut = async (more) => (await read(deploymentsReader, { repos: { github: [APP] }, answers: { 'get-actions-deployments': () => ({ ok: true, deployments: [deployment(1, 'production', 'active')], environments: [{ name: 'production' }, { name: 'old' }], hasNextPage: true, ...more }) } })).parts[0].isCut;
  assert.deepEqual([await cut({}), await cut({ hasNextPage: false }), await cut({ environments: [{ name: 'production' }] })], [true, undefined, undefined]);
  const many = Array.from({ length: 70 }, (_, at) => deployment(at + 1, `env${at}`, at === 69 ? 'waiting' : 'active', { createdAt: new Date(NOW - at * 60_000).toISOString() }));
  const { parts } = await read(deploymentsReader, { repos: { github: [APP] }, answers: { 'get-actions-deployments': () => ({ ok: true, deployments: many }) } });
  assert.deepEqual([parts[0].items.length, parts[0].items.at(-1).id, parts[0].items.at(-2).id], [60, 70, 59]);
  await assert.rejects(read(deploymentsReader, { repos: { github: [APP] }, answers: { 'get-actions-deployments': () => ({ ok: true }) } }), /did not list the deployments/);
  assert.equal((await read(deploymentsReader, { repos: { gitlab: [SHOP] } })).missing, 'No GitHub repository in this project');
});
