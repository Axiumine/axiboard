// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of actions.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { actions, http, setup, path, apiRun, DIR, apiJob, isGraphql, graphql, REPO, SHA } = require('./helpers/actions-world');

test('a run that is a 404 for a moment, as one just started can be, is read again before "Not found"', async () => {
  const saved = { ...actions.RUN_RETRY };
  actions.RUN_RETRY.delayMs = 1;
  try {
    const missing = { ...http(404, { message: 'Not Found' }), stderr: 'gh: Not Found (HTTP 404)' };
    let reads = 0;
    setup((args) => {
      const p = path(args);
      if (p.includes('/jobs')) return http(200, { total_count: 0, jobs: [] });
      if (p.includes('/artifacts')) return http(200, { total_count: 0, artifacts: [] });
      if (p.includes('/concurrency_groups')) return http(200, { total_count: 0, concurrency_groups: [] });
      if (p.includes('/contents/')) return missing;
      reads += 1;
      return reads === 1 ? missing : http(200, apiRun(901, { status: 'queued', conclusion: null }));
    });
    const result = await actions.run(DIR, { runId: 901 });
    assert.deepEqual([result.ok, result.run.id, reads], [true, 901, 2]);
    // Gone for good: "Not found" after the tries.
    actions.resetCaches();
    const calls = setup(() => missing);
    const gone = await actions.run(DIR, { runId: 902 });
    assert.equal(gone.code, 'not-found');
    assert.equal(calls.filter((c) => /actions\/runs\/902$/.test(path(c.args) || '')).length, actions.RUN_RETRY.tries);
  } finally {
    Object.assign(actions.RUN_RETRY, saved);
  }
});

// --- Jobs and logs ---

test('a job comes with its steps and annotations', async () => {
  setup((args) => (path(args).includes('/annotations') ? http(200, [{ path: 'src/a.js', start_line: 3, end_line: 3, annotation_level: 'failure', title: 'Test failed', message: 'expected 1', raw_details: 'stack', blob_href: 'https://github.com/acme/widgets/blob/x/src/a.js' }]) : http(200, apiJob(31, 'test'))));
  const result = await actions.job(DIR, { jobId: 31 });
  assert.deepEqual([result.job.id, result.job.runnerName, result.job.labels, result.job.steps[0].name], [31, 'GitHub Actions 7', ['ubuntu-latest'], 'Set up job']);
  assert.deepEqual(result.annotations, [{ path: 'src/a.js', startLine: 3, endLine: 3, startColumn: null, endColumn: null, level: 'failure', title: 'Test failed', message: 'expected 1', details: 'stack', url: 'https://github.com/acme/widgets/blob/x/src/a.js' }]);
});

test("a finished step's log keeps its timestamps and is kept; one still running says so", async () => {
  let calls = setup(() => ({ code: 0, stderr: '', stdout: '﻿2026-01-01T10:00:01.1234567Z ##[group]Run npm test\r\n2026-01-01T10:00:02.0000000Z \x1b[32mok\x1b[0m\n' }));
  const first = await actions.stepLog(DIR, { jobId: 31, step: 3 });
  assert.deepEqual(calls[0].args, ['api', '--hostname', 'github.com', 'repos/acme/widgets/actions/jobs/31/steps/3/logs']);
  assert.equal(first.text, '2026-01-01T10:00:01.1234567Z ##[group]Run npm test\n2026-01-01T10:00:02.0000000Z ok\n');
  const again = await actions.stepLog(DIR, { jobId: 31, step: 3 });
  assert.deepEqual([again.text, calls.length], [first.text, 1]);
  calls = setup(() => ({ code: 1, stderr: 'gh: Not Found (HTTP 404)', stdout: '' }));
  const pending = await actions.stepLog(DIR, { jobId: 31, step: 4 });
  assert.deepEqual([pending.code, pending.pending], ['not-found', true]);
  for (const bad of [{ jobId: 31, step: 0 }, { jobId: 31, step: 1001 }, { jobId: 'x', step: 1 }, { jobId: 31 }]) {
    assert.equal((await actions.stepLog(DIR, bad)).code, 'bad-request', JSON.stringify(bad));
  }
  assert.equal(calls.length, 1);
});

test("a whole job's log keeps its timestamps for the Actions view", async () => {
  setup(() => ({ code: 0, stderr: '', stdout: '2026-01-01T10:00:01.0000000Z hello\n' }));
  assert.equal((await actions.jobLog(DIR, { jobId: 31 })).text, '2026-01-01T10:00:01.0000000Z hello\n');
});

// --- Workflow files ---

test('a workflow file gives its events, the "Run workflow" fields, its schedule and its jobs', () => {
  const parsed = actions.parseWorkflow(`
name: Nightly
run-name: Nightly for \${{ github.actor }}
on:
  schedule:
    - cron: '0 3 * * *'
      timezone: Europe/Rome
  workflow_dispatch:
    inputs:
      dry: { type: boolean, default: true }
defaults: &defaults
  runs-on: ubuntu-latest
jobs:
  build:
    <<: *defaults
    name: Build it
  release:
    uses: ./.github/workflows/release.yml
    needs: build
`);
  assert.deepEqual([parsed.name, parsed.events, parsed.schedule], ['Nightly', ['schedule', 'workflow_dispatch'], [{ cron: '0 3 * * *', timezone: 'Europe/Rome' }]]);
  assert.deepEqual(
    parsed.dispatch.map((f) => [f.name, f.type, f.default]),
    [['dry', 'boolean', 'true']],
  );
  assert.deepEqual(
    parsed.jobs.map((j) => [j.key, j.name, j.needs, j.uses]),
    [
      ['build', 'Build it', [], null],
      ['release', 'release', ['build'], './.github/workflows/release.yml'],
    ],
  );
  assert.deepEqual(actions.parseWorkflow('on: push\njobs: {}').events, ['push']);
  assert.deepEqual(actions.parseWorkflow('on: [push, pull_request]\njobs: {}').events, ['push', 'pull_request']);
  assert.equal(actions.parseWorkflow('on: push').dispatch, null);
  assert.deepEqual(actions.parseWorkflow('on:\n  workflow_dispatch:\njobs: {}').dispatch, []);
  assert.match(actions.parseWorkflow('jobs: [').error, /not valid YAML/);
  assert.match(actions.parseWorkflow('just text').error, /no workflow/);
});

test('"Run workflow" reads the file at the chosen ref, and offers environments for an environment input', async () => {
  const calls = setup((args) => {
    if (isGraphql(args)) return graphql({ repository: REPO });
    const p = path(args);
    if (p.includes('/environments')) return http(200, { total_count: 2, environments: [{ name: 'staging' }, { name: 'production' }] });
    if (p.includes('/contents/')) return http(200, 'on:\n  workflow_dispatch:\n    inputs:\n      where: { type: environment, required: true }\njobs: {}\n');
    return http(200, { id: 11, name: 'Deploy', path: '.github/workflows/deploy.yml', state: 'active' });
  });
  const form = await actions.dispatchForm(DIR, { workflowId: 11, ref: 'release/1.x' });
  assert.deepEqual([form.available, form.ref, form.defaultBranch, form.canWrite], [true, 'release/1.x', 'main', true]);
  assert.deepEqual(
    form.fields.map((f) => [f.name, f.type, f.required]),
    [['where', 'environment', true]],
  );
  assert.deepEqual(form.environments, ['staging', 'production']);
  assert.deepEqual([form.events, form.schedule], [['workflow_dispatch'], []]);
  assert.ok(calls.some((c) => path(c.args) === 'repos/acme/widgets/contents/.github/workflows/deploy.yml?ref=release%2F1.x'));
  assert.equal((await actions.dispatchForm(DIR, { workflowId: 11, ref: '-x' })).code, 'bad-request');
  assert.equal((await actions.dispatchForm(DIR, { workflowId: '../../x' })).code, 'bad-request');
});

test('a workflow without workflow_dispatch, or disabled, cannot run, and says why', async () => {
  setup((args) => {
    if (isGraphql(args)) return graphql({ repository: REPO });
    if (path(args).includes('/contents/')) return http(200, 'on: push\njobs: {}\n');
    return http(200, { id: 11, name: 'CI', path: '.github/workflows/ci.yml', state: 'active' });
  });
  const form = await actions.dispatchForm(DIR, { workflowId: 'ci.yml' });
  assert.deepEqual([form.available, form.ref], [false, 'main']);
  assert.match(form.reason, /ci\.yml at main has no workflow_dispatch trigger/);
  setup((args) => {
    if (isGraphql(args)) return graphql({ repository: REPO });
    if (path(args).includes('/contents/')) return http(200, 'on: workflow_dispatch\njobs: {}\n');
    return http(200, { id: 11, name: 'CI', path: '.github/workflows/ci.yml', state: 'disabled_manually' });
  });
  const disabled = await actions.dispatchForm(DIR, { workflowId: 'ci.yml' });
  assert.deepEqual([disabled.available, disabled.reason], [false, 'The workflow is disabled: enable it to run it.']);
});

test('a workflow file is read only from .github/workflows, at a ref git would take', async () => {
  const calls = setup(() => http(200, 'on: push\njobs:\n  a: {}\n'));
  const file = await actions.workflowFile(DIR, { path: '.github/workflows/ci.yml', ref: SHA });
  assert.deepEqual([file.ok, file.parsed.jobs.map((j) => j.key)], [true, ['a']]);
  // At a commit it cannot change: read once.
  await actions.workflowFile(DIR, { path: '.github/workflows/ci.yml', ref: SHA });
  assert.equal(calls.length, 1);
  for (const bad of [
    { path: '../.env', ref: 'main' },
    { path: '.github/workflows/../../x.yml', ref: 'main' },
    { path: '.github/workflows/ci.yml', ref: 'a..b' },
  ]) {
    assert.equal((await actions.workflowFile(DIR, bad)).code, 'bad-request', JSON.stringify(bad));
  }
});

test('branches and tags for "Use workflow from", the default branch first', async () => {
  const calls = setup(() => graphql({ repository: { defaultBranchRef: { name: 'main' }, heads: { nodes: [{ name: 'dev' }] }, tags: { nodes: [{ name: 'v1.0.0' }] } } }));
  const result = await actions.refs(DIR, { query: '' });
  assert.deepEqual([result.branches, result.tags], [['main', 'dev'], ['v1.0.0']]);
  assert.equal(JSON.parse(calls[0].opts.input).variables.query, null);
  assert.equal((await actions.refs(DIR, { query: 'x'.repeat(201) })).code, 'bad-request');
});

// --- Management ---

test('a page of caches comes with what they take together; the sort and the branch are checked', async () => {
  const calls = setup((args) =>
    path(args).endsWith('/cache/usage')
      ? http(200, { full_name: 'acme/widgets', active_caches_size_in_bytes: 5 * 1024 * 1024, active_caches_count: 2 })
      : http(200, { total_count: 2, actions_caches: [{ id: 44, ref: 'refs/heads/main', key: 'npm-linux-abc', version: 'v1', last_accessed_at: '2026-01-02T10:00:00Z', created_at: '2026-01-01T10:00:00Z', size_in_bytes: 4 * 1024 * 1024 }] }),
  );
  const result = await actions.caches(DIR, { ref: 'refs/heads/main', key: 'npm-', sort: 'size_in_bytes', direction: 'asc', page: 2 });
  assert.deepEqual(result.caches, [{ id: 44, key: 'npm-linux-abc', ref: 'refs/heads/main', version: 'v1', size: 4194304, createdAt: '2026-01-01T10:00:00Z', lastAccessedAt: '2026-01-02T10:00:00Z' }]);
  assert.deepEqual(result.usage, { count: 2, size: 5242880 });
  assert.ok(calls.some((c) => path(c.args) === 'repos/acme/widgets/actions/caches?per_page=30&page=2&sort=size_in_bytes&direction=asc&ref=refs%2Fheads%2Fmain&key=npm-'));
  for (const bad of [{ sort: 'name' }, { direction: 'up' }, { ref: 'main' }, { key: 'a\nb' }, { page: 0 }]) {
    assert.equal((await actions.caches(DIR, bad)).code, 'bad-request', JSON.stringify(bad));
  }
});

test('the self-hosted runners are read only for an admin, each Idle, Active or Offline', async () => {
  const calls = setup(() => graphql({ repository: REPO }));
  const notAdmin = await actions.runners(DIR, {});
  assert.deepEqual([notAdmin.ok, notAdmin.admin, notAdmin.runners, calls.length], [true, false, [], 1]);
  setup((args) =>
    isGraphql(args)
      ? graphql({ repository: { ...REPO, viewerPermission: 'ADMIN' } })
      : http(200, {
          total_count: 3,
          runners: [
            {
              id: 1,
              name: 'mac-mini',
              os: 'macOS',
              status: 'online',
              busy: false,
              labels: [
                { name: 'self-hosted', type: 'read-only' },
                { name: 'gpu', type: 'custom' },
              ],
            },
            { id: 2, name: 'linux-box', os: 'Linux', status: 'online', busy: true, labels: [] },
            { id: 3, name: 'old', os: 'Linux', status: 'offline', busy: false, labels: [] },
          ],
        }),
  );
  const admin = await actions.runners(DIR, {});
  assert.deepEqual(
    admin.runners.map((r) => [r.name, r.status]),
    [
      ['mac-mini', 'idle'],
      ['linux-box', 'active'],
      ['old', 'offline'],
    ],
  );
  assert.deepEqual(admin.runners[0].labels, [
    { name: 'self-hosted', custom: false },
    { name: 'gpu', custom: true },
  ]);
});

test('deployments: the environments with their active deployment, and a log on Actions opens in the app', async () => {
  const calls = setup(() =>
    graphql({
      repository: {
        environments: {
          totalCount: 2,
          nodes: [
            { databaseId: 5, name: 'production' },
            { databaseId: 6, name: 'staging' },
          ],
        },
        deployments: {
          totalCount: 2,
          pageInfo: { hasNextPage: true, endCursor: 'c2' },
          nodes: [
            {
              databaseId: 81,
              environment: 'production',
              state: 'ACTIVE',
              task: 'deploy',
              commitOid: 'abc',
              createdAt: '2026-01-02T10:00:00Z',
              ref: { name: 'main' },
              creator: { login: 'dev-one' },
              latestStatus: { state: 'SUCCESS', logUrl: 'https://github.com/acme/widgets/actions/runs/900/job/31', environmentUrl: 'https://widgets.example' },
            },
            { databaseId: 80, environment: 'production', state: 'INACTIVE', ref: null, creator: null, latestStatus: null },
          ],
        },
      },
    }),
  );
  const result = await actions.deployments(DIR, { environment: 'production' });
  assert.deepEqual(JSON.parse(calls[0].opts.input).variables, { owner: 'acme', repo: 'widgets', envs: ['production'], after: null });
  assert.deepEqual(
    result.environments.map((e) => [e.name, e.active && e.active.id]),
    [
      ['production', 81],
      ['staging', null],
    ],
  );
  assert.deepEqual(result.deployments[0].actions, { owner: 'acme', repo: 'widgets', runId: 900, attempt: null, jobId: 31 });
  assert.deepEqual([result.deployments[0].state, result.deployments[0].status, result.deployments[1].ref], ['active', 'success', '']);
  assert.deepEqual([result.hasNextPage, result.endCursor], [true, 'c2']);
  assert.equal((await actions.deployments(DIR, { environment: '' })).code, 'bad-request');
});
