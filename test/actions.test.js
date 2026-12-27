// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions.js: what the Actions view reads of GitHub Actions through gh. The
// answers have the shapes of real REST and GraphQL answers, with made-up names.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { actions, setup, isGraphql, graphql, REPO, path, http, DIR, apiRun, SHA, apiJob } = require('./helpers/actions-world');

// --- gh -i ---

test("gh -i's output gives the status, the headers and the body", () => {
  const answer = actions.parseHttp('HTTP/2.0 200 OK\nEtag: W/"abc"\r\nX-Ratelimit-Remaining: 12\r\n\r\n{"a":1}');
  assert.deepEqual(answer, { status: 200, headers: { etag: 'W/"abc"', 'x-ratelimit-remaining': '12' }, body: '{"a":1}' });
  assert.equal(actions.parseHttp('HTTP/2.0 304 Not Modified\nEtag: "abc"\r\n\r\n').status, 304);
  assert.equal(actions.parseHttp('HTTP/2.0 200 OK\n\r\n[]').body, '[]');
  assert.equal(actions.parseHttp('not http'), null);
});

// --- Workflows ---

test("the workflows come with the account's permission, active ones by name first, deleted ones left out", async () => {
  const calls = setup((args) =>
    isGraphql(args)
      ? graphql({ repository: REPO })
      : path(args).includes('/contents/')
        ? { ...http(404, { message: 'Not Found' }), stderr: 'gh: Not Found (HTTP 404)' }
        : http(200, {
            total_count: 4,
            workflows: [
              { id: 1, name: 'lint', path: '.github/workflows/lint.yml', state: 'active', html_url: 'https://github.com/acme/widgets/blob/main/.github/workflows/lint.yml' },
              { id: 2, name: 'Build', path: '.github/workflows/build.yml', state: 'disabled_manually' },
              { id: 3, name: 'Old', path: '.github/workflows/old.yml', state: 'deleted' },
              { id: 4, name: 'Copilot', path: 'dynamic/copilot-swe-agent/copilot', state: 'active' },
            ],
          }),
  );
  const result = await actions.workflows(DIR, {});
  assert.equal(result.ok, true);
  assert.deepEqual(
    result.workflows.map((w) => [w.name, w.file, w.state, w.dynamic]),
    [
      ['Copilot', 'copilot', 'active', true],
      ['lint', 'lint.yml', 'active', false],
      ['Build', 'build.yml', 'disabled_manually', false],
    ],
  );
  assert.deepEqual([result.repo.permission, result.repo.canWrite, result.repo.isAdmin, result.repo.defaultBranch], ['WRITE', true, false, 'main']);
  assert.deepEqual(result.rate, { limit: 5000, remaining: 4990, resetAt: 1800000000000 });
  assert.equal(result.lockfile, false);
  const rest = calls.find((c) => !isGraphql(c.args) && !path(c.args).includes('/contents/'));
  assert.deepEqual(rest.args, ['api', '--hostname', 'github.com', '-i', 'repos/acme/widgets/actions/workflows?per_page=100&page=1']);
});

// --- Runs ---

test("a page of runs: the qualifiers become the API's filters, and the runs come normalised", async () => {
  const fork = apiRun(902, {
    event: 'pull_request',
    head_repository: { full_name: 'someone/widgets' },
    pull_requests: [
      { number: 7, head: { ref: 'feature' }, base: { ref: 'main', repo: { url: 'https://api.github.com/repos/acme/widgets' } } },
      { number: 3, head: { ref: 'main' }, base: { ref: 'main', repo: { url: 'https://api.github.com/repos/other/fork' } } },
    ],
  });
  const calls = setup(() => http(200, { total_count: 40, workflow_runs: [apiRun(901), fork] }, { Etag: 'W/"runs1"' }));
  const result = await actions.runs(DIR, { query: 'is:failure branch:feature/x flaky', page: 2 });
  assert.deepEqual(calls[0].args, ['api', '--hostname', 'github.com', '-i', 'repos/acme/widgets/actions/runs?per_page=25&page=2&status=failure&branch=feature%2Fx']);
  assert.deepEqual([result.total, result.page, result.text, result.runs.length], [40, 2, 'flaky', 2]);
  const [first, second] = result.runs;
  assert.deepEqual([first.id, first.number, first.title, first.workflow, first.sha, first.actor, first.commit.message, first.fromFork], [901, 901, 'Fix the widget', 'CI', SHA, 'dev-one', 'Fix the widget', false]);
  // Only the repository's own pull requests count; a fork's run says so.
  assert.deepEqual(second.pullRequests, [{ number: 7, head: 'feature', base: 'main' }]);
  assert.equal(second.fromFork, true);
});

test('the same page asked again sends its ETag, and a 304 gives the answer kept, at no cost', async () => {
  const calls = setup((args, opts, n) => (n === 1 ? http(200, { total_count: 1, workflow_runs: [apiRun(901)] }, { Etag: 'W/"runs1"' }) : http(304, '', { Etag: '"runs1"', 'X-Ratelimit-Remaining': '4990' })));
  const first = await actions.runs(DIR, {});
  const second = await actions.runs(DIR, {});
  assert.equal(calls[1].args.includes('If-None-Match: W/"runs1"'), true);
  assert.deepEqual([first.fresh, second.fresh], [true, false]);
  assert.deepEqual(
    second.runs.map((r) => r.id),
    [901],
  );
});

test('workflow: in the search names a workflow by name or file; one that does not exist lists nothing', async () => {
  const workflowsAnswer = http(200, { total_count: 1, workflows: [{ id: 11, name: 'Deploy site', path: '.github/workflows/deploy.yml', state: 'active' }] });
  let calls = setup((args) => (path(args).includes('/actions/workflows?') ? workflowsAnswer : http(200, { total_count: 0, workflow_runs: [] })));
  await actions.runs(DIR, { query: 'workflow:"deploy site"' });
  assert.equal(path(calls[1].args), 'repos/acme/widgets/actions/workflows/11/runs?per_page=25&page=1');
  calls = setup((args) => (path(args).includes('/actions/workflows?') ? workflowsAnswer : http(200, { total_count: 0, workflow_runs: [] })));
  await actions.runs(DIR, { query: 'workflow:deploy.yml' });
  assert.equal(path(calls[1].args), 'repos/acme/widgets/actions/workflows/11/runs?per_page=25&page=1');
  calls = setup(() => workflowsAnswer);
  const none = await actions.runs(DIR, { query: 'workflow:nothing' });
  assert.deepEqual([none.ok, none.total, calls.length], [true, 0, 1]);
  assert.match(none.notice, /No workflow is named "nothing"/);
  // A workflow chosen in the sidebar goes in the path, by id or file name.
  calls = setup(() => http(200, { total_count: 0, workflow_runs: [] }));
  await actions.runs(DIR, { workflowId: 'ci.yml' });
  assert.equal(path(calls[0].args), 'repos/acme/widgets/actions/workflows/ci.yml/runs?per_page=25&page=1');
});

test('what is not a page, a search or a workflow never reaches gh', async () => {
  const calls = setup(() => http(200, { total_count: 0, workflow_runs: [] }));
  for (const opts of [{ page: 0 }, { page: 1.5 }, { page: true }, { perPage: 101 }, { query: 'is:broken' }, { query: 'x'.repeat(201) }, { workflowId: '../secrets' }, { workflowId: 'ci.yml --method DELETE' }, { query: 'branch:-x' }]) {
    const result = await actions.runs(DIR, opts);
    assert.equal(result.code, 'bad-request', JSON.stringify(opts));
  }
  assert.equal(calls.length, 0);
});

test("GitHub's hourly limit used up says when it answers again", async () => {
  setup(() => http(403, { message: 'API rate limit exceeded' }, { 'X-Ratelimit-Remaining': '0', 'X-Ratelimit-Reset': '1800000000' }));
  const result = await actions.runs(DIR, {});
  assert.equal(result.code, 'rate-limited');
  assert.equal(result.resetAt, 1800000000000);
  assert.match(result.error, /limit of requests for this hour is used up/);
});

test('a repository GitHub does not know is worded for Actions, not for pull requests', async () => {
  setup(() => ({ ...http(404, { message: 'Not Found' }), stderr: 'gh: Not Found (HTTP 404)' }));
  const result = await actions.runs(DIR, {});
  assert.deepEqual([result.code, result.error], ['not-found', 'GitHub does not know this repository, or your account cannot see it.']);
});

// --- One run ---

const WORKFLOW_YAML = `name: CI
on:
  push:
  workflow_dispatch:
    inputs:
      target: { type: choice, options: [staging, production] }
jobs:
  build:
    strategy:
      matrix:
        os: [ubuntu-latest, macos-latest]
    runs-on: \${{ matrix.os }}
  test:
    needs: build
  deploy:
    needs: [test]
    environment: production
`;

test("a run comes with its jobs, artifacts, annotations and the jobs of its workflow file at the run's commit", async () => {
  const calls = setup((args) => {
    if (isGraphql(args)) {
      return graphql({
        node: {
          checkRuns: {
            pageInfo: { hasNextPage: false },
            nodes: [
              { databaseId: 31, annotations: { totalCount: 1, nodes: [{ path: 'src/widget.js', title: 'Lint', message: 'Unused variable', rawDetails: '', annotationLevel: 'WARNING', location: { start: { line: 4, column: 2 }, end: { line: 4, column: 9 } } }] } },
              { databaseId: 99, annotations: { totalCount: 1, nodes: [{ path: 'x', message: 'from another attempt', annotationLevel: 'FAILURE', location: { start: { line: 1 }, end: { line: 1 } } }] } },
            ],
          },
        },
      });
    }
    const p = path(args);
    if (p.includes('/contents/')) return http(200, WORKFLOW_YAML);
    if (p.includes('/jobs')) return http(200, { total_count: 3, jobs: [apiJob(31, 'build (ubuntu-latest)'), apiJob(32, 'build (macos-latest)'), apiJob(33, 'test', { status: 'in_progress', conclusion: null, completed_at: null })] });
    if (p.includes('/artifacts'))
      return http(200, {
        total_count: 2,
        artifacts: [
          { id: 71, name: 'coverage', size_in_bytes: 2048, digest: 'sha256:abc', expired: false, created_at: '2026-01-01T10:02:00Z', expires_at: '2026-04-01T10:02:00Z' },
          { id: 72, name: 'old', size_in_bytes: 1, expired: true },
        ],
      });
    return http(200, apiRun(900, { status: 'in_progress', conclusion: null }));
  });
  const result = await actions.run(DIR, { runId: 900 });
  assert.equal(result.ok, true);
  assert.deepEqual([result.run.id, result.attempt, result.attempts], [900, 1, 1]);
  assert.deepEqual(
    result.jobs.map((j) => [j.id, j.name, j.status, j.steps.length]),
    [
      [31, 'build (ubuntu-latest)', 'completed', 1],
      [32, 'build (macos-latest)', 'completed', 1],
      [33, 'test', 'in_progress', 1],
    ],
  );
  assert.deepEqual(
    result.artifacts.map((a) => [a.id, a.name, a.size, a.digest]),
    [[71, 'coverage', 2048, 'sha256:abc']],
  );
  assert.deepEqual(Object.keys(result.annotations), ['31']);
  assert.deepEqual(result.annotations[31].items[0], { path: 'src/widget.js', startLine: 4, endLine: 4, startColumn: 2, endColumn: 9, level: 'warning', title: 'Lint', message: 'Unused variable', details: '', url: '' });
  assert.deepEqual(
    result.workflow.jobs.map((j) => [j.key, j.needs, j.matrix, j.environment]),
    [
      ['build', [], true, ''],
      ['test', ['build'], false, ''],
      ['deploy', ['test'], false, 'production'],
    ],
  );
  const paths = calls.filter((c) => !isGraphql(c.args)).map((c) => path(c.args));
  assert.ok(paths.includes('repos/acme/widgets/actions/runs/900'));
  assert.ok(paths.includes('repos/acme/widgets/actions/runs/900/jobs?filter=latest&per_page=100&page=1'));
  assert.ok(paths.includes(`repos/acme/widgets/contents/.github/workflows/ci.yml?ref=${SHA}`));
  const contents = calls.find((c) => path(c.args) && path(c.args).includes('/contents/'));
  assert.ok(contents.args.includes('Accept: application/vnd.github.raw'));
  assert.equal(calls.find((c) => isGraphql(c.args)).args.includes('graphql'), true);
  // Waiting for nothing and not queued: no deployments or concurrency read.
  assert.equal(
    paths.some((p) => /pending_deployments|approvals|concurrency/.test(p)),
    false,
  );
});

test('an attempt reads that attempt and its jobs, and a run waiting for a review reads what waits', async () => {
  const calls = setup((args) => {
    const p = path(args);
    if (p.endsWith('/pending_deployments'))
      return http(200, [
        {
          environment: { id: 5, name: 'production', html_url: 'https://github.com/acme/widgets/deployments/production' },
          wait_timer: 30,
          wait_timer_started_at: '2026-01-01T10:05:00Z',
          current_user_can_approve: true,
          reviewers: [
            { type: 'User', reviewer: { login: 'dev-two' } },
            { type: 'Team', reviewer: { slug: 'ops', name: 'Ops' } },
          ],
        },
      ]);
    if (p.endsWith('/approvals')) return http(200, [{ state: 'approved', user: { login: 'dev-two' }, comment: 'Go', environments: [{ name: 'staging' }] }]);
    if (p.includes('/jobs')) return http(200, { total_count: 0, jobs: [] });
    if (p.includes('/artifacts')) return http(200, { total_count: 0, artifacts: [] });
    if (p.includes('/contents/')) return http(200, WORKFLOW_YAML);
    if (p.endsWith('/attempts/2')) return http(200, apiRun(900, { run_attempt: 2, status: 'waiting', conclusion: null }));
    return http(200, apiRun(900, { run_attempt: 3, status: 'completed' }));
  });
  const result = await actions.run(DIR, { runId: 900, attempt: 2 });
  assert.deepEqual([result.attempt, result.attempts], [2, 3]);
  assert.deepEqual(result.pendingDeployments, [
    {
      environment: { id: 5, name: 'production', url: 'https://github.com/acme/widgets/deployments/production' },
      waitTimer: 30,
      waitTimerStartedAt: '2026-01-01T10:05:00Z',
      canApprove: true,
      reviewers: [
        { type: 'User', name: 'dev-two' },
        { type: 'Team', name: 'ops' },
      ],
    },
  ]);
  assert.deepEqual(result.approvals, [{ state: 'approved', user: 'dev-two', comment: 'Go', environments: ['staging'] }]);
  const paths = calls.map((c) => path(c.args));
  assert.ok(paths.includes('repos/acme/widgets/actions/runs/900/attempts/2/jobs?per_page=100&page=1'));
  for (const bad of [0, 101, 'x', 1.5]) assert.equal((await actions.run(DIR, { runId: 900, attempt: bad })).code, 'bad-request');
  for (const bad of [0, -1, 'abc', '1 2', true, null]) assert.equal((await actions.run(DIR, { runId: bad })).code, 'bad-request');
});

test('a dynamic workflow (no file) reads no file, and a queued run reads its concurrency group', async () => {
  const calls = setup((args) => {
    const p = path(args);
    if (p.includes('/concurrency_groups'))
      return http(200, {
        total_count: 1,
        concurrency_groups: [
          {
            group_name: 'deploy-main',
            group_members: [
              { run_id: 899, status: 'in_progress', position: 0 },
              { run_id: 900, status: 'pending', position: 1 },
            ],
          },
        ],
      });
    if (p.includes('/jobs')) return http(200, { total_count: 0, jobs: [] });
    if (p.includes('/artifacts')) return http(200, { total_count: 0, artifacts: [] });
    return http(200, apiRun(900, { status: 'pending', conclusion: null, path: 'dynamic/copilot-swe-agent/copilot' }));
  });
  const result = await actions.run(DIR, { runId: 900 });
  assert.equal(result.workflow.dynamic, true);
  assert.deepEqual(result.concurrency, [
    {
      name: 'deploy-main',
      members: [
        { runId: 899, jobId: null, status: 'in_progress', position: 0 },
        { runId: 900, jobId: null, status: 'pending', position: 1 },
      ],
    },
  ]);
  assert.equal(
    calls.some((c) => path(c.args) && path(c.args).includes('/contents/')),
    false,
  );
});
