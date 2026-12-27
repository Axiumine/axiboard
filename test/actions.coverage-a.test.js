// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/actions.ts, part one: what each normalizer makes of an answer that has every field, and of one that has none
// (GitHub leaves fields out, and answers null for some entries), and the readers of gh's output.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const pr = require(srcPaths.file('src/main/pull-requests.ts'));
const actions = require(srcPaths.file('src/main/actions.ts'));

const TARGET = { host: 'github.com', owner: 'acme', repo: 'widgets' };

beforeEach(() => actions.resetCaches());

test('the exported limits and checks', () => {
  assert.equal(actions.RUNS_PAGE, 25);
  assert.equal(actions.validId('12'), 12);
  assert.equal(actions.validId(12), 12);
  assert.equal(actions.validId(0), null);
  assert.equal(actions.validId('x'), null);
  assert.equal(actions.validId(1.5), null);
  assert.equal(actions.validInt('5', 1, 10), 5);
  assert.equal(actions.validInt(11, 1, 10), null);
  assert.equal(actions.validInt(2.5, 1, 10), null);
  assert.equal(actions.validInt('12345678901234567', 1, 10), null);
  assert.equal(actions.workflowArg(' 7'), null);
  assert.equal(actions.workflowArg('7'), '7');
  assert.equal(actions.workflowArg('ci.yml'), 'ci.yml');
  assert.equal(actions.workflowArg('../ci.yml'), null);
  assert.equal(actions.isRef('a'.repeat(40)), true);
  assert.equal(actions.isRef('-x'), false);
  assert.equal(actions.repoPath(TARGET), 'repos/acme/widgets');
  for (const query of [actions.ANNOTATIONS_QUERY, actions.DEPLOYMENTS_QUERY, actions.REFS_QUERY, actions.REPO_QUERY]) assert.match(query, /^query\(/);
  assert.deepEqual(actions.RUN_RETRY, { tries: 3, delayMs: 1500 });
});

test("reword puts GitHub's failures in the Actions view's words, and leaves a success or an unknown code alone", () => {
  assert.equal(actions.reword(null), null);
  const ok = { ok: true };
  assert.equal(actions.reword(ok), ok);
  assert.match(actions.reword({ error: 'x', code: 'gh-missing' }).error, /GitHub CLI \(gh\) is needed/);
  assert.equal(actions.reword({ error: 'x', code: 'not-found' }).error, 'GitHub does not know this repository, or your account cannot see it.');
  assert.equal(actions.reword({ error: 'x', code: 'not-found' }, 'custom').error, 'custom');
  const other = { error: 'x', code: 'gh-failed' };
  assert.equal(actions.reword(other), other);
});

test('parseHttp reads CRLF and LF heads, a head with no body, and lines that are no header', () => {
  assert.deepEqual(actions.parseHttp('HTTP/1.1 200 OK\r\nA: 1\r\n\r\nbody'), { status: 200, headers: { a: '1' }, body: 'body' });
  assert.deepEqual(actions.parseHttp('HTTP/1.1 200 OK\nA: 1\nnot a header\n:x\n\nbody'), { status: 200, headers: { a: '1' }, body: 'body' });
  assert.deepEqual(actions.parseHttp('HTTP/2 204 No Content\nEtag: "x"'), { status: 204, headers: { etag: '"x"' }, body: '' });
  assert.deepEqual(actions.parseHttp('HTTP/2 200 OK\n\nbody'), { status: 200, headers: {}, body: 'body' });
  assert.deepEqual(actions.parseHttp('HTTP/2 200 OK\n\r\nbody'), { status: 200, headers: {}, body: 'body' });
  assert.equal(actions.parseHttp(undefined), null);
});

test('normalizeRun: every field of a run, and a run that has none', () => {
  const full = actions.normalizeRun(
    {
      id: 1,
      run_number: 2,
      run_attempt: 3,
      display_title: 'Title',
      name: 'CI',
      workflow_id: 4,
      path: '.github/workflows/ci.yml',
      event: 'push',
      status: 'queued',
      conclusion: 'success',
      head_branch: 'main',
      head_sha: 'abc',
      actor: { login: 'a', avatar_url: 'https://x/a' },
      triggering_actor: { login: 't' },
      head_repository: { full_name: 'Fork/Widgets' },
      repository: { full_name: 'acme/widgets' },
      pull_requests: [null, { number: 1 }, { number: 2, base: {} }, { number: 3, base: { repo: {} } }, { number: 4, head: { ref: 'f' }, base: { ref: 'main', repo: { url: 'https://api.github.com/repos/ACME/Widgets' } } }, { number: 5, head: null, base: { repo: { url: 'https://api.github.com/repos/acme/widgets' } } }],
      head_commit: { id: 'c1', message: 'First\nSecond', author: { name: 'Dev' } },
      created_at: 'c',
      run_started_at: 's',
      updated_at: 'u',
      html_url: 'https://x/run',
      check_suite_id: 9,
      check_suite_node_id: 'CS_x',
      referenced_workflows: [{ path: 'p', sha: 's', ref: 'r' }, {}],
    },
    TARGET,
  );
  assert.deepEqual(full.pullRequests, [
    { number: 4, head: 'f', base: 'main' },
    { number: 5, head: '', base: '' },
  ]);
  assert.deepEqual([full.title, full.attempt, full.fromFork, full.actorAvatar, full.triggeringActor], ['Title', 3, true, 'https://x/a', 't']);
  assert.deepEqual(full.commit, { id: 'c1', message: 'First', author: 'Dev' });
  assert.deepEqual(full.referencedWorkflows, [
    { path: 'p', sha: 's', ref: 'r' },
    { path: '', sha: '', ref: '' },
  ]);

  const bare = actions.normalizeRun({ id: 1 }, TARGET);
  assert.deepEqual([bare.number, bare.attempt, bare.title, bare.workflowId, bare.status, bare.conclusion, bare.actor, bare.actorAvatar, bare.fromFork, bare.commit, bare.checkSuiteId, bare.createdAt], [0, 1, '', null, null, null, '', null, false, null, null, null]);
  assert.deepEqual(bare.pullRequests, []);
  assert.equal(actions.normalizeRun({ id: 1, name: 'Only name' }, TARGET).title, 'Only name');
  assert.equal(actions.normalizeRun({ id: 1, head_repository: { full_name: 'a/b' }, repository: { full_name: 'A/B' } }, TARGET).fromFork, false, 'the same repository in another case');
  assert.equal(actions.normalizeRun({ id: 1, head_repository: { full_name: 'a/b' } }, TARGET).fromFork, false, 'no base repository to compare with');
  assert.deepEqual(actions.normalizeRun({ id: 1, head_commit: {} }, TARGET).commit, { id: '', message: '', author: '' });
});

test('normalizeJob, normalizeArtifact, normalizePending, normalizeAnnotation: full and bare', () => {
  const job = actions.normalizeJob({
    id: 1,
    name: 'build',
    status: 'completed',
    conclusion: 'success',
    created_at: 'a',
    started_at: 'b',
    completed_at: 'c',
    html_url: 'u',
    run_id: 2,
    run_attempt: 3,
    runner_name: 'r',
    runner_group_name: 'g',
    labels: ['x'],
    workflow_name: 'CI',
    head_branch: 'main',
    head_sha: 's',
    steps: [null, { number: 1, name: 'n', status: 'completed', conclusion: 'success', started_at: 's', completed_at: 'e' }, { number: 2 }],
  });
  assert.deepEqual(job.steps[0], { number: 1, name: 'n', status: 'completed', conclusion: 'success', startedAt: 's', completedAt: 'e' });
  assert.deepEqual(job.steps[1], { number: 2, name: '', status: null, conclusion: null, startedAt: null, completedAt: null });
  assert.deepEqual([job.attempt, job.runnerGroup, job.labels], [3, 'g', ['x']]);
  const bareJob = actions.normalizeJob({ id: 1 });
  assert.deepEqual([bareJob.name, bareJob.attempt, bareJob.labels, bareJob.steps, bareJob.runId, bareJob.url], ['', 1, [], [], null, '']);
  assert.deepEqual(actions.normalizeJob({ id: 1, labels: 'ubuntu' }).labels, []);

  assert.deepEqual(actions.normalizeArtifact({ id: 1, name: 'a', size_in_bytes: 5, digest: 'sha256:x', expired: true, created_at: 'c', updated_at: 'u', expires_at: 'e' }), { id: 1, name: 'a', size: 5, digest: 'sha256:x', expired: true, createdAt: 'c', updatedAt: 'u', expiresAt: 'e' });
  assert.deepEqual(actions.normalizeArtifact({ id: 1 }), { id: 1, name: '', size: 0, digest: null, expired: false, createdAt: null, updatedAt: null, expiresAt: null });

  const pending = actions.normalizePending({
    environment: { id: 3, name: 'prod', html_url: 'u' },
    wait_timer: 5,
    wait_timer_started_at: 't',
    current_user_can_approve: true,
    reviewers: [null, { type: 'User', reviewer: { login: 'a' } }, { type: 'Team', reviewer: { slug: 't' } }, { reviewer: { name: 'n' } }, { type: 'User' }],
  });
  assert.deepEqual(
    pending.reviewers.map((r) => [r.type, r.name]),
    [
      ['User', 'a'],
      ['Team', 't'],
      ['', 'n'],
      ['User', ''],
    ],
  );
  assert.deepEqual([pending.canApprove, pending.waitTimer, pending.environment.id], [true, 5, 3]);
  assert.deepEqual(actions.normalizePending({}), { environment: { id: null, name: '', url: '' }, waitTimer: 0, waitTimerStartedAt: null, canApprove: false, reviewers: [] });

  assert.deepEqual(actions.normalizeAnnotation({ path: 'a.js', start_line: 1, end_line: 2, start_column: 3, end_column: 4, annotation_level: 'WARNING', title: 't', message: 'm', raw_details: 'd', blob_href: 'u' }), {
    path: 'a.js',
    startLine: 1,
    endLine: 2,
    startColumn: 3,
    endColumn: 4,
    level: 'warning',
    title: 't',
    message: 'm',
    details: 'd',
    url: 'u',
  });
  assert.deepEqual(actions.normalizeAnnotation({}), { path: '', startLine: null, endLine: null, startColumn: null, endColumn: null, level: 'notice', title: '', message: '', details: '', url: '' });
});

test('normalizeCache, normalizeRunner, normalizeDeployment: full and bare', () => {
  assert.deepEqual(actions.normalizeCache({ id: 1, key: 'k', ref: 'r', version: 'v', size_in_bytes: 9, created_at: 'c', last_accessed_at: 'l' }), { id: 1, key: 'k', ref: 'r', version: 'v', size: 9, createdAt: 'c', lastAccessedAt: 'l' });
  assert.deepEqual(actions.normalizeCache({ id: 1 }), { id: 1, key: '', ref: '', version: '', size: 0, createdAt: null, lastAccessedAt: null });

  const runner = actions.normalizeRunner({ id: 1, name: 'n', os: 'Linux', status: 'online', busy: true, ephemeral: true, labels: [null, { name: 'gpu', type: 'custom' }, { type: 'read-only' }] });
  assert.deepEqual([runner.status, runner.busy, runner.ephemeral], ['active', true, true]);
  assert.deepEqual(runner.labels, [
    { name: 'gpu', custom: true },
    { name: '', custom: false },
  ]);
  assert.equal(actions.normalizeRunner({ id: 1, status: 'online' }).status, 'idle');
  assert.deepEqual(actions.normalizeRunner({ id: 1 }), { id: 1, name: '', os: '', status: 'offline', busy: false, ephemeral: false, labels: [] });

  const deployment = actions.normalizeDeployment({
    databaseId: 1,
    environment: 'prod',
    state: 'ACTIVE',
    task: 'deploy',
    description: 'd',
    commitOid: 'abc',
    ref: { name: 'main' },
    creator: { login: 'dev' },
    createdAt: 'c',
    updatedAt: 'u',
    latestStatus: { state: 'SUCCESS', description: 's', logUrl: 'https://github.com/acme/widgets/actions/runs/5/job/6', environmentUrl: 'https://prod', createdAt: 'x' },
  });
  assert.deepEqual([deployment.state, deployment.status, deployment.sha, deployment.ref, deployment.creator, deployment.environmentUrl], ['active', 'success', 'abc', 'main', 'dev', 'https://prod']);
  assert.deepEqual([deployment.actions.runId, deployment.actions.jobId], [5, 6]);
  const bare = actions.normalizeDeployment({});
  assert.deepEqual([bare.environment, bare.state, bare.ref, bare.creator, bare.status, bare.logUrl, bare.actions, bare.createdAt], ['', '', '', '', '', '', null, null]);
});

test('parseWorkflow reads strings, lists and maps of triggers, jobs of every shape, and refuses what is no workflow', () => {
  assert.match(actions.parseWorkflow('a: [').error, /not valid YAML/);
  assert.match(actions.parseWorkflow(undefined).error, /not valid YAML: expected a document/);
  assert.equal(actions.parseWorkflow('~').error, 'The workflow file has no workflow in it.');
  assert.equal(actions.parseWorkflow('- a').error, 'The workflow file has no workflow in it.');
  assert.equal(actions.parseWorkflow('just text').error, 'The workflow file has no workflow in it.');
  assert.deepEqual(actions.parseWorkflow('on: push\njobs: {}').events, ['push']);
  assert.deepEqual(actions.parseWorkflow('on: [push, 5, pull_request]').events, ['push', 'pull_request']);
  assert.deepEqual(actions.parseWorkflow('true: push').events, ['push'], 'a reader that turns `on` into true');
  assert.deepEqual(actions.parseWorkflow('name: x').events, []);
  assert.deepEqual(actions.parseWorkflow('on: 5').events, []);
  const full = actions.parseWorkflow(`
name: CI
run-name: Run \${{ github.actor }}
on:
  workflow_dispatch:
    inputs:
      target: { description: Where, required: true, type: choice, options: [a, b], default: a }
  schedule:
    - cron: '0 3 * * *'
      timezone: Europe/Rome
    - cron: '5 4 * * *'
    - { cron: 7 }
    - null
jobs:
  build:
    name: Build it
    needs: [lint, 3]
    strategy: { matrix: { os: [a] } }
    environment: staging
  lint:
    needs: build
    uses: ./.github/workflows/lint.yml
    environment: { name: prod }
  empty:
  odd: 5
  noenv:
    environment: { url: x }
    strategy: nope
`);
  assert.deepEqual([full.name, full.runName], ['CI', 'Run ${{ github.actor }}']);
  assert.deepEqual(full.schedule, [
    { cron: '0 3 * * *', timezone: 'Europe/Rome' },
    { cron: '5 4 * * *', timezone: '' },
  ]);
  assert.equal(full.dispatch.length, 1);
  assert.deepEqual(
    full.jobs.map((j) => [j.key, j.name, j.needs, j.matrix, j.uses, j.environment]),
    [
      ['build', 'Build it', ['lint'], true, null, 'staging'],
      ['lint', 'lint', ['build'], false, './.github/workflows/lint.yml', 'prod'],
      ['empty', 'empty', [], false, null, ''],
      ['odd', 'odd', [], false, null, ''],
      ['noenv', 'noenv', [], false, null, ''],
    ],
  );
  assert.deepEqual(actions.parseWorkflow('on:\n  workflow_dispatch:\n').dispatch, [], 'a dispatch with no inputs');
  assert.deepEqual(actions.parseWorkflow('on: [workflow_dispatch]').dispatch, []);
  assert.deepEqual(actions.parseWorkflow('on: push\njobs: [a]').jobs, []);
  assert.deepEqual(actions.parseWorkflow('on: push\njobs: ~').jobs, []);
  assert.equal(actions.parseWorkflow('on: push\nname: 5').name, '5');
  assert.equal(actions.parseWorkflow('on: push\nname: [a]').name, '');
  assert.equal(actions.parseWorkflow('on: push\nname: ~').name, '');
});

test("the readers of gh's output: the rate budget, the ETag, the limit, a refusal and a throw", async () => {
  const lines = (headers) =>
    Object.entries(headers)
      .map(([k, v]) => `${k}: ${v}\r\n`)
      .join('');
  const ratel = (headers) => ({ code: 1, stdout: `HTTP/2.0 403 Forbidden\n${lines(headers)}\r\n{}`, stderr: 'gh: HTTP 403' });
  const ok = (status, body, headers = {}) => ({ code: 0, stdout: `HTTP/2.0 ${status} OK\n${lines(headers)}\r\n${body}`, stderr: '' });
  let answer = ok(200, '{"a":1}', { 'X-Ratelimit-Limit': '5000', 'X-Ratelimit-Remaining': '10', 'X-Ratelimit-Reset': 'soon' });
  const calls = [];
  pr.init({
    git: { remoteList: async () => [], configListIncludes: async () => [] },
    runGh: async (args) => {
      calls.push(args);
      if (answer instanceof Error) throw answer;
      return answer;
    },
  });
  assert.deepEqual((await actions.restGet(TARGET, 'repos/a/b', { accept: 'application/vnd.github.raw' })).body, '{"a":1}');
  assert.deepEqual(actions.rateNow(), { limit: 5000, remaining: 10, resetAt: null }, 'a reset time that is no number');
  assert.deepEqual(calls[0].slice(-2), ['-H', 'Accept: application/vnd.github.raw']);
  answer = ok(200, '{}', { 'X-Ratelimit-Limit': '1', 'X-Ratelimit-Remaining': '1', 'X-Ratelimit-Reset': '10', 'X-Ratelimit-Resource': 'graphql' });
  await actions.restGet(TARGET, 'repos/a/c');
  assert.equal(actions.rateNow().limit, 5000, "another resource's budget is not the REST one");
  answer = ok(200, '{}', { 'X-Ratelimit-Limit': 'x', 'X-Ratelimit-Remaining': 'y' });
  await actions.restGet(TARGET, 'repos/a/d');
  assert.equal(actions.rateNow().limit, 5000, 'a budget that is no number is ignored');
  answer = { code: 0, stdout: 'not http at all', stderr: '' };
  assert.equal((await actions.restGet(TARGET, 'repos/a/e')).ok, undefined, 'no status line: a failure of gh');
  answer = ok(304, '', {});
  assert.equal((await actions.restGet(TARGET, 'repos/a/f')).ok, undefined, 'a 304 with nothing kept is not an answer');
  answer = new Error('gh timed out');
  assert.equal((await actions.restGet(TARGET, 'repos/a/g')).code, 'gh-failed');
  answer = ratel({ 'X-Ratelimit-Remaining': '0', 'X-Ratelimit-Reset': '1800000000' });
  const limited = await actions.restGet(TARGET, 'repos/a/h');
  assert.equal(limited.code, 'rate-limited');
  assert.equal(limited.resetAt, 1800000000000);
  assert.match(limited.error, /answers again at \d\d:\d\d/);
  answer = ratel({ 'Retry-After': '30' });
  const retry = await actions.restGet(TARGET, 'repos/a/i');
  assert.equal(retry.code, 'rate-limited');
  assert.ok(retry.resetAt > Date.now());
  answer = { code: 1, stdout: 'HTTP/2.0 429 Too Many\n\r\n{}', stderr: '' };
  const none = await actions.restGet(TARGET, 'repos/a/j');
  assert.deepEqual([none.code, none.resetAt], ['rate-limited', null]);
  assert.match(none.error, /too many requests/);
  answer = { code: 1, stdout: 'HTTP/2.0 403 Forbidden\n\r\n{}', stderr: 'gh: HTTP 403' };
  assert.equal((await actions.restGet(TARGET, 'repos/a/k')).code, 'gh-failed', 'a 403 that is not about the limit');
});

test('restJson and restPages: an answer that is not JSON, one page, many pages and a total that says more', async () => {
  const ok = (body) => ({ code: 0, stdout: `HTTP/2.0 200 OK\n\r\n${body}`, stderr: '' });
  let handler = (args) => (args ? ok('not json') : null);
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] }, runGh: async (...given) => handler(...given) });
  assert.equal((await actions.restJson(TARGET, 'repos/a/b')).code, 'gh-failed');
  handler = (args) => (args ? ok('{"x":1}') : null);
  assert.deepEqual((await actions.restJson(TARGET, 'repos/a/c')).json, { x: 1 });
  handler = () => ({ code: 1, stdout: '', stderr: 'gh: HTTP 500' });
  assert.equal((await actions.restPages(TARGET, 'repos/a/d', 'items')).ok, undefined);

  handler = () => ok(JSON.stringify([1, 2, 3]));
  assert.deepEqual(await actions.restPages(TARGET, 'repos/a/e', null), { ok: true, items: [1, 2, 3], total: 3, truncated: false });
  handler = () => ok('null');
  assert.deepEqual(await actions.restPages(TARGET, 'repos/a/f', 'items'), { ok: true, items: [], total: 0, truncated: false });
  handler = () => ok('{}');
  assert.equal((await actions.restPages(TARGET, 'repos/a/g?x=1', 'items')).total, 0);
  const seen = [];
  handler = (args) => {
    seen.push(args.at(-1));
    const page = Number(/&page=(\d+)/.exec(args.at(-1))[1]);
    return ok(JSON.stringify({ total_count: 230, items: Array.from({ length: page < 3 ? 100 : 30 }, (_, i) => i) }));
  };
  const all = await actions.restPages(TARGET, 'repos/a/h?q=1', 'items');
  assert.deepEqual([all.items.length, all.total, all.truncated], [230, 230, false]);
  assert.match(seen[0], /h\?q=1&per_page=100&page=1/);
  handler = () => ok(JSON.stringify({ total_count: 500, items: Array.from({ length: 100 }, (_, i) => i) }));
  const cut = await actions.restPages(TARGET, 'repos/a/i', 'items', { max: 2 });
  assert.deepEqual([cut.items.length, cut.truncated], [200, true]);
});
