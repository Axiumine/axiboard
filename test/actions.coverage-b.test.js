// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/actions.ts, part two: what each reader of the Actions view answers when GitHub fails it, when it answers with
// less than it could, and the paths test/actions.test.js does not take.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');
const pr = require(srcPaths.file('src/main/pull-requests.ts'));
const actions = require(srcPaths.file('src/main/actions.ts'));

const DIR = '/code/widgets';
const SHA = 'c'.repeat(40);
const MISSING = { code: 1, stdout: 'HTTP/2.0 404 Not Found\n\r\n{}', stderr: 'gh: Not Found (HTTP 404)' };
const BOOM = { code: 1, stdout: 'HTTP/2.0 500 Server Error\n\r\n{}', stderr: 'gh: HTTP 500' };
const ok = (body) => ({ code: 0, stdout: `HTTP/2.0 200 OK\n\r\n${typeof body === 'string' ? body : JSON.stringify(body)}`, stderr: '' });
const gql = (data) => ({ code: 0, stderr: '', stdout: JSON.stringify({ data }) });
const gqlError = () => ({ code: 0, stderr: '', stdout: JSON.stringify({ errors: [{ message: 'HTTP 500 broke' }] }) });
/** A REST stand-in: the answer of the first rule `[pattern, answer]` whose pattern the path matches, else an empty one. */
const routes =
  (...rules) =>
  (p) =>
    (rules.find(([pattern]) => pattern.test(p)) ?? [null, ok({})])[1];
const REPO = { nameWithOwner: 'acme/widgets', url: 'u', viewerPermission: 'ADMIN', isArchived: false, isFork: false, defaultBranchRef: { name: 'main' } };

/** gh stand-in: `route(path, args, opts)` for REST, `graphql(query, variables)` for GraphQL. */
function setup({ route = () => ok({}), graphql = () => gql({ repository: REPO }), remotes = [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], gitFails = false } = {}) {
  const calls = [];
  pr.init({
    git: {
      remoteList: async () => {
        if (gitFails) throw new Error('git is gone');
        return remotes;
      },
      configListIncludes: async () => [],
    },
    runGh: async (args, opts = {}) => {
      calls.push({ args, opts });
      if (args[1] === 'graphql') {
        const { query, variables } = JSON.parse(opts.input);
        return graphql(query, variables);
      }
      return route(args.find((a) => /^repos\//.test(a)) || '', args, opts);
    },
  });
  return calls;
}

beforeEach(() => actions.resetCaches());

test('a repository that cannot be found is the answer of every reader', async () => {
  setup({ remotes: [] });
  for (const call of [
    () => actions.workflows(DIR),
    () => actions.runs(DIR),
    () => actions.run(DIR, { runId: 1 }),
    () => actions.job(DIR, { jobId: 1 }),
    () => actions.stepLog(DIR, { jobId: 1, step: 1 }),
    () => actions.workflowFile(DIR, { path: '.github/workflows/ci.yml', ref: 'main' }),
    () => actions.dispatchForm(DIR, { workflowId: 1 }),
    () => actions.refs(DIR),
    () => actions.caches(DIR),
    () => actions.runners(DIR),
    () => actions.deployments(DIR),
  ])
    assert.equal((await call()).code, 'no-github-remote');
  setup({ gitFails: true });
  assert.equal((await actions.workflows(DIR)).code, 'git-failed');
  assert.equal((await actions.withTarget(DIR, 'origin')).failure.code, 'git-failed');
});

test('the sidebar names a workflow with no name by its file or id, and says where it fails', async () => {
  setup({ route: (p) => (p.includes('/contents/') ? ok({}) : ok({ total_count: 3, workflows: [{ id: 5 }, { id: 6, path: '.github/workflows/x.yml' }, { id: 7, name: 'Named', path: 'dynamic/z' }] })) });
  const result = await actions.workflows(DIR);
  assert.deepEqual(
    result.workflows.map((w) => [w.id, w.name, w.state, w.dynamic, w.url, w.createdAt]),
    [
      [5, '5', 'active', true, '', null],
      [7, 'Named', 'active', true, '', null],
      [6, 'x.yml', 'active', false, '', null],
    ],
  );
  assert.equal(result.lockfile, true);
  setup({ route: (p) => (p.includes('/contents/') ? MISSING : ok({ workflows: [] })), graphql: () => gqlError() });
  assert.equal((await actions.workflows(DIR)).code, 'gh-failed');
  setup({ route: (p) => (p.includes('/contents/') ? MISSING : BOOM) });
  const failed = await actions.workflows(DIR);
  assert.deepEqual([failed.code, failed.remote !== undefined], ['gh-failed', true]);
});

test('runs: a search that names a workflow by its file, a list that cannot be read, and an answer with nothing in it', async () => {
  const routes = [];
  setup({
    route: (p) => {
      routes.push(p);
      return p.includes('/actions/workflows?')
        ? ok({
            workflows: [
              { id: 11, name: 'CI', path: '.github/workflows/ci.yml' },
              { id: 12, path: '.github/workflows/lint.yml' },
            ],
          })
        : ok({});
    },
  });
  const byFile = await actions.runs(DIR, { query: 'workflow:lint.yml' });
  assert.deepEqual([byFile.ok, byFile.workflowId, byFile.total, byFile.runs], [true, 12, 0, []]);
  assert.ok(routes.some((p) => p.startsWith('repos/acme/widgets/actions/workflows/12/runs?')));
  const byName = await actions.runs(DIR, { query: 'workflow:ci', workflowId: '' });
  assert.equal(byName.workflowId, 11);
  const byNumber = await actions.runs(DIR, { workflowId: 'ci.yml' });
  assert.equal(byNumber.workflowId, 'ci.yml');
  assert.equal((await actions.runs(DIR, { workflowId: 'ci.yml', query: 'workflow:other' })).workflowId, 'ci.yml', 'a workflow given beats one in the search');
  assert.equal((await actions.runs(DIR, { workflowId: 5 })).workflowId, 5);
  setup({ route: (p) => (p.includes('/actions/workflows?') ? BOOM : ok({})) });
  assert.equal((await actions.runs(DIR, { query: 'workflow:ci' })).code, 'gh-failed');
  setup({ route: () => MISSING });
  assert.match((await actions.runs(DIR, { workflowId: 5 })).error, /does not know this workflow/);
  assert.match((await actions.runs(DIR)).error, /does not know this repository/);
  setup({ route: () => ok({ workflow_runs: null }) });
  assert.deepEqual([(await actions.runs(DIR)).runs, (await actions.runs(DIR)).total], [[], 0]);
  assert.equal((await actions.runs(DIR, { query: 'is:nonsense:' })).code === undefined, false, 'a query the model refuses is a bad request or runs as text');
});

const JOB = (id, extra = {}) => ({ id, name: `job ${id}`, status: 'completed', conclusion: 'success', ...extra });
const RUN = (extra = {}) => ({ id: 900, status: 'completed', conclusion: 'success', run_attempt: 1, path: '.github/workflows/ci.yml', head_sha: SHA, check_suite_node_id: 'CS_kwDOABC', ...extra });

test('a run that cannot be read: the list of its jobs, the repository and the run itself', async () => {
  setup({ route: (p) => (p.includes('/jobs') ? BOOM : ok(RUN())) });
  assert.equal((await actions.run(DIR, { runId: 900 })).code, 'gh-failed');
  setup({ route: (p) => (p.includes('/jobs') ? MISSING : ok(RUN())) });
  const saved = { ...actions.RUN_RETRY };
  actions.RUN_RETRY.delayMs = 1;
  try {
    assert.match((await actions.run(DIR, { runId: 900 })).error, /does not know this workflow run/);
    setup({ route: () => MISSING });
    assert.match((await actions.run(DIR, { runId: 900 })).error, /does not know this workflow run/);
  } finally {
    Object.assign(actions.RUN_RETRY, saved);
  }
});

test('a run reads its attempt count, tolerates artifacts that fail, and says when its workflow file cannot be read', async () => {
  setup({
    route: (p) => {
      if (p.includes('/jobs')) return ok({ total_count: 1, jobs: [JOB(31, { status: 'queued' })] });
      if (p.includes('/artifacts')) return BOOM;
      if (p.includes('/contents/')) return MISSING;
      if (p.endsWith('/attempts/2')) return ok(RUN({ run_attempt: 2 }));
      return ok(RUN({ run_attempt: undefined }));
    },
  });
  const result = await actions.run(DIR, { runId: 900, attempt: 2 });
  assert.deepEqual([result.attempt, result.attempts, result.artifacts], [2, 2, []], 'the latest run says nothing: the attempt asked for');
  assert.match(result.workflow.error, /There is no \.github\/workflows\/ci\.yml at ccccccc/);
  assert.deepEqual(result.annotations, {}, 'no job has finished');
  const noLatest = await (async () => {
    setup({ route: routes([/\/jobs/, ok({ jobs: [] })], [/\/artifacts/, ok({ artifacts: [] })], [/\/contents\//, MISSING], [/\/attempts\/3$/, ok(RUN({ run_attempt: 3 }))], [/./, BOOM]) });
    return actions.run(DIR, { runId: 900, attempt: 3 });
  })();
  assert.equal(noLatest.attempts, 3, 'the latest run cannot be read: the attempt asked for');
});

test('a run that waits or queues tolerates what it cannot read, and reads the shapes GitHub has used', async () => {
  setup({
    route: (p) => {
      if (p.includes('/jobs')) return ok({ jobs: [] });
      if (p.includes('/artifacts')) return ok({ artifacts: [] });
      if (p.endsWith('/pending_deployments')) return ok({ not: 'a list' });
      if (p.endsWith('/approvals')) return ok([null, {}, { environments: [null, {}, { name: 'prod' }] }]);
      return ok(RUN({ status: 'waiting', path: 'dynamic/x' }));
    },
  });
  const waiting = await actions.run(DIR, { runId: 900 });
  assert.deepEqual(waiting.pendingDeployments, []);
  assert.deepEqual(waiting.approvals, [
    { state: '', user: '', comment: '', environments: [] },
    { state: '', user: '', comment: '', environments: ['', 'prod'] },
  ]);
  setup({ route: routes([/\/jobs/, ok({ jobs: [] })], [/\/artifacts/, ok({ artifacts: [] })], [/\/(approvals|pending_deployments)$/, BOOM], [/./, ok(RUN({ status: 'waiting', path: 'dynamic/x' }))]) });
  assert.deepEqual((await actions.run(DIR, { runId: 900 })).approvals, []);

  const concurrency = (body) => {
    setup({ route: routes([/\/jobs/, ok({ jobs: [] })], [/\/artifacts/, ok({ artifacts: [] })], [/\/concurrency_groups/, body], [/./, ok(RUN({ status: 'queued', path: 'dynamic/x' }))]) });
    return actions.run(DIR, { runId: 900 }).then((r) => r.concurrency);
  };
  assert.deepEqual(await concurrency(ok({ groups: [null, { name: 'g', members: [null, { job_id: 4, status: 's', position: 'x' }, { run_id: 8, position: 2 }] }, {}] })), [
    {
      name: 'g',
      members: [
        { runId: null, jobId: 4, status: 's', position: null },
        { runId: 8, jobId: null, status: '', position: 2 },
      ],
    },
    { name: '', members: [] },
  ]);
  assert.deepEqual(await concurrency(ok(null)), []);
  assert.deepEqual(await concurrency(BOOM), []);
});

test('the annotations of a run: every shape of check run, a page after another, and every way the read can end', async () => {
  const pages = [];
  const withAnnotations = (graphql, run = RUN()) => {
    setup({
      route: routes([/\/jobs/, ok({ jobs: [JOB(31), JOB(32), JOB(33)] })], [/\/artifacts/, ok({ artifacts: [] })], [/\/contents\//, MISSING], [/./, ok(run)]),
      graphql: (query, variables) => {
        pages.push(variables.after);
        return graphql(query, variables);
      },
    });
    return actions.run(DIR, { runId: 900 }).then((r) => r.annotations);
  };
  const pageOne = {
    node: {
      checkRuns: {
        pageInfo: { hasNextPage: true, endCursor: 'c1' },
        nodes: [
          null,
          { databaseId: 0 },
          { databaseId: 31, annotations: null },
          { databaseId: 32, annotations: { nodes: [null] } },
          { databaseId: 33, annotations: { nodes: [{}, { path: 'a', annotationLevel: 'FAILURE', title: 't', message: 'm', rawDetails: 'd', location: { start: { line: 1, column: 2 }, end: { line: 3, column: 4 } } }] } },
        ],
      },
    },
  };
  const pageTwo = { node: { checkRuns: { nodes: [{ databaseId: 31, annotations: { totalCount: 9, nodes: [{ path: 'b', location: { start: null, end: {} } }] } }] } } };
  const found = await withAnnotations((query, { after }) => gql(after ? pageTwo : pageOne));
  assert.deepEqual(pages, [null, 'c1']);
  assert.deepEqual(Object.keys(found).sort(), ['31', '33']);
  assert.deepEqual(found[33].items[1], { path: 'a', startLine: 1, endLine: 3, startColumn: 2, endColumn: 4, level: 'failure', title: 't', message: 'm', details: 'd', url: '' });
  assert.deepEqual([found[33].total, found[31].total], [2, 9], 'the total GitHub says, else the count read');
  assert.deepEqual(found[33].items[0], { path: '', startLine: null, endLine: null, startColumn: null, endColumn: null, level: 'notice', title: '', message: '', details: '', url: '' });
  assert.deepEqual(found[31].items[0].startLine, null);
  assert.deepEqual(await withAnnotations(() => gqlError()), {}, 'a read that fails leaves the run without annotations');
  assert.deepEqual(await withAnnotations(() => gql({ node: null })), {});
  assert.deepEqual(await withAnnotations(() => gql({ node: { checkRuns: { nodes: null } } })), {});
  assert.deepEqual(await withAnnotations(() => gql({ node: {} })), {});
  pages.length = 0;
  assert.deepEqual(await withAnnotations(() => gql({ node: { checkRuns: { pageInfo: { hasNextPage: true, endCursor: 'again' }, nodes: [] } } })), {});
  assert.equal(pages.length, 5, 'at most five pages');
  pages.length = 0;
  assert.deepEqual(await withAnnotations(() => gql({ node: { checkRuns: { nodes: [] } } }), RUN({ check_suite_node_id: 'no way!' })), {});
  assert.deepEqual(await withAnnotations(() => gql({ node: { checkRuns: { nodes: [] } } }), RUN({ check_suite_node_id: undefined })), {});
  assert.deepEqual(pages, [], 'a check suite id that is no id is not asked for');
});

test('a job: the repository, the job itself, and annotations that cannot be read', async () => {
  assert.equal((await actions.job(DIR, {})).code, 'bad-request');
  setup({ route: () => MISSING });
  assert.match((await actions.job(DIR, { jobId: 1 })).error, /does not know this job/);
  setup({ route: (p) => (p.includes('/annotations') ? BOOM : ok(JOB(1))) });
  const result = await actions.job(DIR, { jobId: 1 });
  assert.deepEqual([result.ok, result.annotations], [true, []]);
  setup({ route: (p) => (p.includes('/annotations') ? ok([null, { message: 'm' }]) : ok(JOB(1))) });
  assert.equal((await actions.job(DIR, { jobId: 1 })).annotations.length, 1, 'a null entry is left out');
});

test('a step log that cannot be read: gh that throws, that fails, that says to allow escapes, and one that is not there yet', async () => {
  setup({
    route: () => {
      throw new Error('gh timed out');
    },
  });
  assert.deepEqual(await actions.stepLog(DIR, { jobId: 1, step: 1 }), { error: 'gh timed out', code: 'gh-failed' });
  setup({
    route: () => {
      throw Object.assign(new Error('x'), { code: 'gh-missing' });
    },
  });
  assert.match((await actions.stepLog(DIR, { jobId: 1, step: 1 })).error, /GitHub CLI \(gh\) is needed/);
  setup({ route: () => ({ code: 1, stdout: '', stderr: 'boom' }) });
  assert.deepEqual(await actions.stepLog(DIR, { jobId: 1, step: 1 }), { error: 'boom', code: 'gh-failed' });
  const calls = setup({ route: (p, args) => (args.includes('--allow-escape-sequences') ? { code: 0, stdout: 'plain\n', stderr: '' } : { code: 1, stdout: '', stderr: 'use --allow-escape-sequences' }) });
  assert.equal((await actions.stepLog(DIR, { jobId: 1, step: 1 })).ok, true);
  assert.equal(calls.length, 2);
});

test("the log of a whole job says in the Actions view's words when GitHub has none", async () => {
  setup({ route: () => MISSING });
  assert.match((await actions.jobLog(DIR, { jobId: 1 })).error, /GitHub has no log of this job/);
});

const WORKFLOW = 'on: [push, workflow_dispatch]\njobs:\n  a:\n    steps: []\n';

test('a workflow file: refused paths, a file that cannot be read, one that is too big, one that is not YAML', async () => {
  const path = '.github/workflows/ci.yml';
  assert.equal((await actions.workflowFile(DIR, { path: 'x.yml', ref: 'main' })).code, 'bad-request');
  assert.equal((await actions.workflowFile(DIR, { path, ref: '-x' })).code, 'bad-request');
  assert.equal((await actions.workflowFile(DIR)).code, 'bad-request');
  setup({ route: () => MISSING });
  assert.equal((await actions.workflowFile(DIR, { path, ref: 'main' })).error, `There is no ${path} at main.`);
  assert.equal((await actions.workflowFile(DIR, { path, ref: SHA })).error, `There is no ${path} at ${SHA.slice(0, 7)}.`);
  setup({ route: () => ok('x'.repeat(1024 * 1024 + 1)) });
  assert.equal((await actions.workflowFile(DIR, { path, ref: 'main' })).error, 'The workflow file is larger than the app reads.');
  setup({ route: () => ok('') });
  const empty = await actions.workflowFile(DIR, { path, ref: 'main' });
  assert.deepEqual([empty.ok, empty.text, empty.parsed], [true, '', null], 'an empty file: nothing to read, said in words');
  setup({ route: () => ok('a: [') });
  const broken = await actions.workflowFile(DIR, { path, ref: 'main' });
  assert.deepEqual([broken.ok, broken.parsed, broken.text, broken.error.startsWith('The workflow file is not valid YAML')], [true, null, 'a: [', true]);
  setup({ route: () => ok(WORKFLOW) });
  const good = await actions.workflowFile(DIR, { path, ref: 'main' });
  assert.deepEqual([good.ok, good.error, good.parsed.events], [true, null, ['push', 'workflow_dispatch']]);
});

test('a workflow file at a commit is read once, and at a branch again with its ETag', async () => {
  const calls = setup({ route: () => ok(WORKFLOW) });
  const path = '.github/workflows/ci.yml';
  await actions.workflowFile(DIR, { path, ref: SHA });
  await actions.workflowFile(DIR, { path, ref: SHA });
  assert.equal(calls.length, 1, 'a commit cannot change');
  await actions.workflowFile(DIR, { path, ref: 'main' });
  await actions.workflowFile(DIR, { path, ref: 'main' });
  assert.equal(calls.length, 3, 'a branch is asked again');
});

const WF = (extra = {}) => ({ id: 11, name: 'CI', path: '.github/workflows/ci.yml', state: 'active', ...extra });

test('"Run workflow" for a workflow that cannot be read or run says why', async () => {
  assert.equal((await actions.dispatchForm(DIR, { workflowId: '../x' })).code, 'bad-request');
  assert.equal((await actions.dispatchForm(DIR, { workflowId: 1, ref: '-x' })).code, 'bad-request');
  setup({ graphql: () => gqlError() });
  assert.equal((await actions.dispatchForm(DIR, { workflowId: 11 })).code, 'gh-failed');
  setup({ route: () => MISSING });
  assert.match((await actions.dispatchForm(DIR, { workflowId: 11 })).error, /does not know this workflow/);
  setup({ route: () => ok(WF({ path: 'dynamic/copilot' })) });
  assert.match((await actions.dispatchForm(DIR, { workflowId: 11 })).reason, /GitHub runs this workflow itself/);
  setup({ route: () => ok(WF()), graphql: () => gql({ repository: { ...REPO, defaultBranchRef: null } }) });
  const noBranch = await actions.dispatchForm(DIR, { workflowId: 11 });
  assert.deepEqual([noBranch.reason, noBranch.ref, noBranch.defaultBranch], ['The repository has no default branch.', null, null]);
  setup({ route: (p) => (p.includes('/contents/') ? MISSING : ok(WF())) });
  assert.match((await actions.dispatchForm(DIR, { workflowId: 11 })).reason, /There is no \.github\/workflows\/ci\.yml at main/);
});

test('"Run workflow" lists the environments of an environment input, and copes with a list that is missing or half null', async () => {
  const YAML_ENV = 'on:\n  workflow_dispatch:\n    inputs:\n      where: { type: environment }\n';
  const form = (environments) => {
    setup({ route: routes([/\/contents\//, ok(YAML_ENV)], [/\/environments/, environments], [/./, ok(WF())]) });
    return actions.dispatchForm(DIR, { workflowId: 11, ref: 'release' });
  };
  const found = await form(ok({ environments: [null, { name: 'prod' }, {}, { name: 'staging' }] }));
  assert.deepEqual([found.environments, found.available, found.ref, found.fields.length], [['prod', 'staging'], true, 'release', 1]);
  assert.deepEqual((await form(ok(null))).environments, []);
  assert.deepEqual((await form(BOOM)).environments, []);
  setup({ route: (p) => (p.includes('/contents/') ? ok(YAML_ENV) : ok(WF({ state: 'disabled_manually' }))) });
  const disabled = await actions.dispatchForm(DIR, { workflowId: 11 });
  assert.deepEqual([disabled.available, disabled.reason], [false, 'The workflow is disabled: enable it to run it.']);
});

test('branches and tags: a search, a default branch that matches or not, and answers with parts missing', async () => {
  const refs = (repository, query) => {
    setup({ graphql: () => gql({ repository }) });
    return actions.refs(DIR, { query });
  };
  assert.equal((await actions.refs(DIR, { query: 5 })).code, 'bad-request');
  assert.equal((await actions.refs(DIR, { query: 'x'.repeat(201) })).code, 'bad-request');
  setup({ graphql: () => gqlError() });
  assert.equal((await actions.refs(DIR)).code, 'gh-failed');
  const full = await refs({ defaultBranchRef: { name: 'main' }, heads: { nodes: [null, { name: 'dev' }, {}] }, tags: { nodes: [{ name: 'v1' }] } });
  assert.deepEqual([full.branches, full.tags, full.defaultBranch], [['main', 'dev'], ['v1'], 'main']);
  assert.deepEqual((await refs({ defaultBranchRef: { name: 'main' }, heads: { nodes: [{ name: 'main' }] } })).branches, ['main'], 'listed already');
  assert.deepEqual((await refs({ defaultBranchRef: { name: 'main' }, heads: { nodes: [] } }, 'MA')).branches, ['main'], 'it matches the search');
  assert.deepEqual((await refs({ defaultBranchRef: { name: 'main' }, heads: { nodes: [] } }, 'zzz')).branches, [], 'it does not');
  const bare = await refs({});
  assert.deepEqual([bare.branches, bare.tags, bare.defaultBranch], [[], [], null]);
});

test('caches: the list that fails, the usage that fails or is empty, and a list that is empty', async () => {
  assert.equal((await actions.caches(DIR, { direction: 'up' })).code, 'bad-request');
  assert.equal((await actions.caches(DIR, { key: 5 })).code, 'bad-request');
  assert.equal((await actions.caches(DIR, { key: 'a\u0001' })).code, 'bad-request');
  assert.equal((await actions.caches(DIR, { key: 'k'.repeat(513) })).code, 'bad-request');
  assert.equal((await actions.caches(DIR, { ref: '' })).code === 'bad-request', false, 'an empty branch is no filter');
  setup({ route: () => BOOM });
  assert.equal((await actions.caches(DIR)).code, 'gh-failed');
  setup({ route: (p) => (p.includes('/cache/usage') ? BOOM : ok({})) });
  const noUsage = await actions.caches(DIR, { ref: 'refs/heads/main', key: 'npm' });
  assert.deepEqual([noUsage.ok, noUsage.caches, noUsage.total, noUsage.usage], [true, [], 0, null]);
  setup({ route: (p) => (p.includes('/cache/usage') ? ok({}) : ok({ actions_caches: [null, { id: 1 }], total_count: 1 })) });
  const sparse = await actions.caches(DIR);
  assert.deepEqual([sparse.caches.length, sparse.usage], [1, { count: 0, size: 0 }]);
  setup({ route: (p) => (p.includes('/cache/usage') ? ok({ active_caches_count: 2, active_caches_size_in_bytes: 9 }) : ok({ actions_caches: [] })) });
  assert.deepEqual((await actions.caches(DIR)).usage, { count: 2, size: 9 });
});

test('runners: the repository that fails, an account that is no admin, and a list that fails', async () => {
  setup({ graphql: () => gqlError() });
  assert.equal((await actions.runners(DIR)).code, 'gh-failed');
  setup({ graphql: () => gql({ repository: { ...REPO, viewerPermission: 'WRITE' } }) });
  const notAdmin = await actions.runners(DIR);
  assert.deepEqual([notAdmin.admin, notAdmin.runners, notAdmin.total], [false, [], 0]);
  setup({ route: () => BOOM });
  assert.equal((await actions.runners(DIR)).code, 'gh-failed');
  setup({ route: () => ok({ total_count: 2, runners: [null, { id: 1, name: 'r', status: 'online' }] }) });
  const admin = await actions.runners(DIR);
  assert.deepEqual([admin.admin, admin.runners.length, admin.total], [true, 1, 2]);
});

test('deployments: refused arguments, a read that fails, and answers with parts missing', async () => {
  assert.equal((await actions.deployments(DIR, { environment: 5 })).code, 'bad-request');
  assert.equal((await actions.deployments(DIR, { environment: '' })).code, 'bad-request');
  assert.equal((await actions.deployments(DIR, { environment: 'e'.repeat(256) })).code, 'bad-request');
  assert.equal((await actions.deployments(DIR, { after: '' })).code, 'bad-request');
  setup({ graphql: () => gqlError() });
  assert.equal((await actions.deployments(DIR)).code, 'gh-failed');
  const seen = [];
  setup({
    graphql: (query, variables) => {
      seen.push(variables);
      return gql({ repository: {} });
    },
  });
  const empty = await actions.deployments(DIR);
  assert.deepEqual([empty.environments, empty.deployments, empty.totalCount, empty.hasNextPage, empty.endCursor], [[], [], 0, false, null]);
  assert.deepEqual(seen[0], { owner: 'acme', repo: 'widgets', envs: null, after: null });
  setup({
    graphql: (query, variables) => {
      seen.push(variables);
      return gql({
        repository: {
          environments: { nodes: [null, { databaseId: 1, name: 'prod' }, { databaseId: 2, name: 'staging' }] },
          deployments: { totalCount: 4, pageInfo: { hasNextPage: true, endCursor: 'next' }, nodes: [null, { environment: 'prod', state: 'ACTIVE' }, { environment: 'prod', state: 'INACTIVE' }] },
        },
      });
    },
  });
  const page = await actions.deployments(DIR, { environment: 'prod', after: 'abc' });
  assert.deepEqual(seen.at(-1), { owner: 'acme', repo: 'widgets', envs: ['prod'], after: 'abc' });
  assert.deepEqual(
    page.environments.map((e) => [e.name, e.active && e.active.state]),
    [
      ['prod', 'active'],
      ['staging', null],
    ],
  );
  assert.deepEqual([page.totalCount, page.hasNextPage, page.endCursor, page.deployments.length], [4, true, 'next', 2]);
});

test('the answers GitHub kept are kept at most 400 at a time, the oldest first out', async () => {
  setup({ route: () => ({ code: 0, stdout: 'HTTP/2.0 200 OK\nEtag: "e"\r\n\r\n{}', stderr: '' }) });
  const target = { host: 'github.com', owner: 'acme', repo: 'widgets' };
  for (let i = 0; i < 402; i++) await actions.restGet(target, `repos/acme/widgets/n/${i}`);
  const kept = [];
  setup({
    route: (p, args) => {
      kept.push(args.some((a) => /If-None-Match/.test(a)));
      return { code: 0, stdout: `HTTP/2.0 200 OK\nEtag: "e"\r\n\r\n{}`, stderr: '' };
    },
  });
  await actions.restGet(target, 'repos/acme/widgets/n/0');
  await actions.restGet(target, 'repos/acme/widgets/n/401');
  assert.deepEqual(kept, [false, true], 'the first was let go, the last is still there');
});

test('a YAML reader that fails with less than a YAML error is worded all the same', () => {
  const yaml = require('js-yaml');
  const load = yaml.load;
  try {
    yaml.load = () => {
      throw { message: 'only a message' };
    };
    assert.equal(actions.parseWorkflow('x: 1').error, 'The workflow file is not valid YAML: only a message');
    yaml.load = () => {
      throw 'a plain string';
    };
    assert.equal(actions.parseWorkflow('x: 1').error, 'The workflow file is not valid YAML: a plain string');
    yaml.load = () => {
      throw { reason: 'first line\nsecond line' };
    };
    assert.equal(actions.parseWorkflow('x: 1').error, 'The workflow file is not valid YAML: first line');
  } finally {
    yaml.load = load;
  }
});
