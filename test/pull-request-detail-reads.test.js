// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of pull-request-detail.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { setup, json, detail, DIR, pullRequest, SHA, pr } = require('./helpers/pull-request-detail-world');

test('a conversation needs a pull request number and a real cursor, and says when GitHub has no such pull request', async () => {
  const calls = setup(() => json({ repository: { pullRequest: null } }));
  assert.equal((await detail.conversation(DIR, { number: '7 --x' })).code, 'bad-request');
  assert.equal((await detail.conversation(DIR, { number: 7, after: '' })).code, 'bad-request');
  assert.equal(calls.length, 0);
  assert.equal((await detail.conversation(DIR, { number: 7 })).code, 'not-found');
  setup(() => ({ code: 0, stderr: '', stdout: JSON.stringify({ errors: [{ message: 'Could not resolve to a PullRequest with the number of 7.' }] }) }));
  assert.equal((await detail.conversation(DIR, { number: 7 })).code, 'not-found');
});

// --- Commits ---

function commitNode(i) {
  return {
    commit: {
      oid: String(i).padStart(40, '0'),
      abbreviatedOid: String(i).padStart(7, '0'),
      messageHeadline: `Step ${i}`,
      messageBody: i === 1 ? 'Why it changed' : '',
      committedDate: '2026-01-03T10:00:00Z',
      url: `https://github.com/acme/widgets/commit/${i}`,
      author: i === 2 ? { name: 'Somebody', user: null } : { name: 'Dev One', user: { login: 'dev-one', avatarUrl: null } },
      statusCheckRollup: i === 1 ? { state: 'FAILURE' } : null,
    },
  };
}

test('commits are read 100 at a time, at most the 250 GitHub lists', async () => {
  const calls = setup(() => pullRequest({ commits: { totalCount: 300, pageInfo: { hasNextPage: true, endCursor: 'next' }, nodes: [commitNode(1), commitNode(2)] } }));
  const result = await detail.commits(DIR, { number: 7 });
  assert.equal(calls.length, 3);
  assert.equal(calls[1].input.variables.after, 'next');
  assert.equal(result.truncated, true);
  assert.equal(result.totalCount, 300);
  assert.deepEqual(result.commits[0], {
    oid: '1'.padStart(40, '0'),
    short: '0000001',
    headline: 'Step 1',
    body: 'Why it changed',
    date: '2026-01-03T10:00:00Z',
    author: 'dev-one',
    avatar: null,
    url: 'https://github.com/acme/widgets/commit/1',
    checks: 'FAILURE',
  });
  assert.equal(result.commits[1].author, 'Somebody');
  assert.equal(result.commits[1].checks, null);
});

test("a commit's files come from REST with only its full hash in the path", async () => {
  const line = JSON.stringify({ filename: 'src/a.js', status: 'modified', additions: 1, deletions: 0, patch: '@@ -1 +1 @@\n-a\n+b' });
  const calls = setup(() => ({ code: 0, stderr: '', stdout: `${line}\n` }));
  const result = await detail.commitFiles(DIR, { sha: SHA });
  assert.deepEqual(calls[0].args, ['api', '--hostname', 'github.com', '--paginate', `repos/acme/widgets/commits/${SHA}?per_page=100`, '--jq', '.files[] | {filename, previous_filename, status, additions, deletions, patch}']);
  assert.deepEqual(
    result.files.map((f) => [f.path, f.status, f.insertions]),
    [['src/a.js', 'modified', 1]],
  );
  for (const sha of ['main', 'abc', `${SHA}; rm -rf`, SHA.toUpperCase(), undefined]) {
    assert.equal((await detail.commitFiles(DIR, { sha })).code, 'bad-request', String(sha));
  }
  assert.equal(calls.length, 1);
});

// --- Checks ---

test('checks are sorted as gh pr checks sorts them', () => {
  const run = (status, conclusion) => detail.checkBucket('run', status, conclusion);
  assert.equal(run('IN_PROGRESS', null), 'pending');
  assert.equal(run('QUEUED', null), 'pending');
  assert.equal(run('COMPLETED', 'SUCCESS'), 'pass');
  assert.equal(run('COMPLETED', 'NEUTRAL'), 'pass');
  assert.equal(run('COMPLETED', 'SKIPPED'), 'skipped');
  assert.equal(run('COMPLETED', 'CANCELLED'), 'cancelled');
  for (const conclusion of ['FAILURE', 'TIMED_OUT', 'ACTION_REQUIRED', 'STARTUP_FAILURE']) assert.equal(run('COMPLETED', conclusion), 'fail');
  assert.equal(detail.checkBucket('status', 'SUCCESS'), 'pass');
  assert.equal(detail.checkBucket('status', 'ERROR'), 'fail');
  assert.equal(detail.checkBucket('status', 'EXPECTED'), 'pending');
});

test('the checks of the last commit come with their workflow, their job and a count per state', async () => {
  const calls = setup(() =>
    pullRequest({
      headRefOid: SHA,
      commits: {
        nodes: [
          {
            commit: {
              oid: SHA,
              statusCheckRollup: {
                state: 'FAILURE',
                contexts: {
                  totalCount: 3,
                  pageInfo: { hasNextPage: false, endCursor: null },
                  nodes: [
                    {
                      __typename: 'CheckRun',
                      databaseId: 9001,
                      name: 'test',
                      status: 'COMPLETED',
                      conclusion: 'FAILURE',
                      startedAt: '2026-01-04T10:00:00Z',
                      completedAt: '2026-01-04T10:03:00Z',
                      detailsUrl: 'https://github.com/acme/widgets/actions/runs/1/job/9001',
                      title: null,
                      isRequired: true,
                      checkSuite: { app: { name: 'GitHub Actions' }, workflowRun: { databaseId: 1, event: 'pull_request', url: 'https://github.com/acme/widgets/actions/runs/1', workflow: { name: 'CI' } } },
                    },
                    { __typename: 'CheckRun', databaseId: 77, name: 'coverage', status: 'IN_PROGRESS', conclusion: null, startedAt: null, completedAt: null, detailsUrl: 'https://ci.example/77', title: 'Measuring', isRequired: false, checkSuite: { app: { name: 'Example CI' }, workflowRun: null } },
                    { __typename: 'StatusContext', context: 'deploy/preview', state: 'SUCCESS', description: 'Deployed', targetUrl: 'https://preview.example/7', createdAt: '2026-01-04T10:05:00Z', isRequired: false },
                  ],
                },
              },
            },
          },
        ],
      },
    }),
  );
  const result = await detail.checks(DIR, { number: 7 });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', number: 7, after: null });
  assert.equal(result.rollup, 'FAILURE');
  assert.equal(result.headOid, SHA);
  assert.deepEqual(result.summary, { pass: 1, fail: 1, pending: 1, skipped: 0, cancelled: 0 });
  const [test1, coverage, deploy] = result.checks;
  assert.deepEqual([test1.kind, test1.id, test1.group, test1.runId, test1.bucket, test1.required, test1.actions], ['run', 9001, 'CI', 1, 'fail', true, true]);
  assert.deepEqual([coverage.group, coverage.bucket, coverage.actions, coverage.title], ['Example CI', 'pending', false, 'Measuring']);
  assert.deepEqual([deploy.kind, deploy.name, deploy.bucket, deploy.url, deploy.actions], ['status', 'deploy/preview', 'pass', 'https://preview.example/7', false]);
});

test('a pull request without checks has none', async () => {
  setup(() => pullRequest({ headRefOid: SHA, commits: { nodes: [{ commit: { oid: SHA, statusCheckRollup: null } }] } }));
  const result = await detail.checks(DIR, { number: 7 });
  assert.deepEqual([result.ok, result.rollup, result.checks.length], [true, null, 0]);
});

// --- A job's log ---

test("a job's log loses its colours and timestamps, and asks gh to let escapes through only when gh says so", async () => {
  const raw = '﻿2026-01-04T10:00:00.1234567Z ##[group]Run tests\n2026-01-04T10:00:01.0000000Z \x1b[31mFAIL\x1b[0m widget.test.js\r\n';
  const calls = setup((args) => (args.includes('--allow-escape-sequences') ? { code: 0, stderr: '', stdout: raw } : { code: 1, stderr: 'the response contains terminal escape sequences; pass --allow-escape-sequences to output it anyway', stdout: '' }));
  const result = await detail.jobLog(DIR, { jobId: 131772433205 });
  assert.deepEqual(
    calls.map((c) => c.args),
    [
      ['api', '--hostname', 'github.com', 'repos/acme/widgets/actions/jobs/131772433205/logs'],
      ['api', '--hostname', 'github.com', 'repos/acme/widgets/actions/jobs/131772433205/logs', '--allow-escape-sequences'],
    ],
  );
  assert.deepEqual(result, { ok: true, jobId: 131772433205, text: '##[group]Run tests\nFAIL widget.test.js\n', truncated: false });
});

test('a log without escapes is read once, a missing one is explained, and only a job id reaches gh', async () => {
  let calls = setup(() => ({ code: 0, stderr: '', stdout: 'plain\n' }));
  assert.equal((await detail.jobLog(DIR, { jobId: 5 })).text, 'plain\n');
  assert.equal(calls.length, 1);
  setup(() => ({ code: 1, stderr: 'gh: Not Found (HTTP 404)', stdout: '' }));
  assert.match((await detail.jobLog(DIR, { jobId: 5 })).error, /once the job has finished/);
  calls = setup(() => ({ code: 0, stderr: '', stdout: '' }));
  for (const jobId of ['5/../../x', -1, 0, 1.5, 'abc', undefined]) assert.equal((await detail.jobLog(DIR, { jobId })).code, 'bad-request', String(jobId));
  assert.equal(calls.length, 0);
});

test('only the end of a very long log is kept, from a whole line', () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i}`).join('\n');
  const result = detail.cleanLog(lines, 60);
  assert.equal(result.truncated, true);
  assert.ok(result.text.endsWith('line 99'));
  assert.ok(/^line \d+/.test(result.text));
  assert.ok(Buffer.byteLength(result.text) <= 60);
});

// --- Viewed, branches, candidates, preview ---

test('viewed files are those this account marked, or whose mark a change dismissed', async () => {
  const calls = setup((_a, _o, n) =>
    pullRequest({
      files:
        n === 1
          ? {
              pageInfo: { hasNextPage: true, endCursor: 'f1' },
              nodes: [
                { path: 'a.js', viewerViewedState: 'VIEWED' },
                { path: 'b.js', viewerViewedState: 'UNVIEWED' },
              ],
            }
          : { pageInfo: { hasNextPage: false, endCursor: null }, nodes: [{ path: 'c.js', viewerViewedState: 'DISMISSED' }] },
    }),
  );
  const result = await detail.viewed(DIR, { number: 7 });
  assert.equal(calls.length, 2);
  assert.deepEqual(result.viewed, { 'a.js': 'VIEWED', 'c.js': 'DISMISSED' });
});

test('branches for Change base come by name, with the default one', async () => {
  const calls = setup(() => json({ repository: { defaultBranchRef: { name: 'main' }, refs: { totalCount: 3, nodes: [{ name: 'develop' }, { name: 'main' }, { name: 'release' }] } } }));
  const result = await detail.branches(DIR, { query: 'rel' });
  assert.deepEqual(calls[0].input.variables, { owner: 'acme', repo: 'widgets', query: 'rel' });
  assert.match(calls[0].input.query, /refPrefix: "refs\/heads\/"/);
  assert.deepEqual(result, { ok: true, defaultBranch: 'main', branches: ['develop', 'main', 'release'], totalCount: 3 });
  assert.equal((await detail.branches(DIR, { query: 'x'.repeat(201) })).code, 'bad-request');
  // Not among the first 100 by name: the default branch comes all the same, when it matches.
  setup(() => json({ repository: { defaultBranchRef: { name: 'trunk' }, refs: { totalCount: 300, nodes: [{ name: 'aaa' }] } } }));
  assert.deepEqual((await detail.branches(DIR, {})).branches, ['trunk', 'aaa']);
  assert.deepEqual((await detail.branches(DIR, { query: 'TR' })).branches, ['trunk', 'aaa']);
  assert.deepEqual((await detail.branches(DIR, { query: 'aa' })).branches, ['aaa']);
});

test("the sidebar is offered the repository's labels and the people who may be assigned", async () => {
  let calls = setup(() => json({ repository: { labels: { totalCount: 1, nodes: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: null }] } } }));
  assert.deepEqual(await detail.candidates(DIR, { kind: 'labels' }), { ok: true, kind: 'labels', items: [{ id: 'L_1', name: 'bug', color: 'd73a4a', description: '' }], totalCount: 1 });
  assert.match(calls[0].input.query, /labels\(first: 100/);
  calls = setup(() => json({ repository: { assignableUsers: { totalCount: 1, nodes: [{ id: 'U_2', login: 'dev-two', name: null, avatarUrl: null }] } } }));
  assert.deepEqual((await detail.candidates(DIR, { kind: 'users', query: 'dev' })).items, [{ id: 'U_2', login: 'dev-two', name: '', avatar: null }]);
  assert.equal(calls[0].input.variables.query, 'dev');
  assert.equal((await detail.candidates(DIR, { kind: 'teams' })).code, 'bad-request');
  assert.equal(calls.length, 1);
});

test("the preview is GitHub's own HTML, the text going on stdin", async () => {
  const calls = setup(() => ({ code: 0, stderr: '', stdout: '<p>Hi <strong>there</strong></p>\n' }));
  const result = await detail.renderMarkdown(DIR, { text: 'Hi **there**' });
  assert.deepEqual(calls[0].args, ['api', '--hostname', 'github.com', '--method', 'POST', 'markdown', '--input', '-']);
  assert.deepEqual(calls[0].input, { text: 'Hi **there**', mode: 'gfm', context: 'acme/widgets' });
  assert.deepEqual(result, { ok: true, html: '<p>Hi <strong>there</strong></p>\n' });
  assert.deepEqual(await detail.renderMarkdown(DIR, { text: '   ' }), { ok: true, html: '' });
  assert.equal((await detail.renderMarkdown(DIR, { text: 'x'.repeat(detail.MAX_MARKDOWN + 1) })).code, 'bad-request');
  assert.equal((await detail.renderMarkdown(DIR, { text: 42 })).code, 'bad-request');
  assert.equal(calls.length, 1);
});

test('without a GitHub remote nothing is read', async () => {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'https://gitlab.com/acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args) => {
      calls.push(args);
      return {};
    },
  });
  for (const result of [await detail.conversation(DIR, { number: 7 }), await detail.checks(DIR, { number: 7 }), await detail.branches(DIR, {})]) {
    assert.equal(result.code, 'no-github-remote');
  }
  assert.equal(calls.length, 0);
});
