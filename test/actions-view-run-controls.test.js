// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of actions-view.test.js.

const { test } = require('node:test');
const assert = require('node:assert/strict');
const { ctx, NOW, run, job, repoData, SHA } = require('./helpers/actions-view-world');

test('artifacts: delete only for those who may write; their digest shortened', () => {
  const artifacts = [{ id: 7, name: 'coverage', size: 2048, digest: 'sha256:0123456789abcdef0123456789', expiresAt: '2026-04-01T00:00:00Z' }];
  const writer = ctx.actArtifactsHtml(artifacts, { canWrite: true, now: NOW });
  assert.match(writer, /data-act="artifact-download" data-name="coverage"/);
  assert.match(writer, /data-act="artifact-delete" data-id="7"/);
  assert.match(writer, /2 KB/);
  assert.match(writer, /sha256:0123456789ab…/);
  assert.doesNotMatch(ctx.actArtifactsHtml(artifacts, { canWrite: false, now: NOW }), /artifact-delete/);
  assert.equal(ctx.actArtifactsHtml([]), '');
});

test("what a run waits for: a fork's approval, a review of its deployments, its place in a concurrency group", () => {
  const answer = {
    run: run({ status: 'waiting', conclusion: null }),
    pendingDeployments: [{ environment: { id: 5, name: 'production' }, waitTimer: 0, canApprove: true, reviewers: [{ type: 'User', name: 'dev-two' }] }],
    approvals: [{ state: 'approved', user: 'dev-two', comment: 'Go', environments: ['staging'] }],
    concurrency: [
      {
        name: 'deploy',
        members: [
          { runId: 899, position: 0 },
          { runId: 900, position: 1 },
        ],
      },
    ],
  };
  const html = ctx.actRunWaitsHtml(answer, { canWrite: true, now: NOW });
  assert.match(html, /production needs approval to start deploying changes/);
  assert.match(html, /data-act="review-deployments"/);
  assert.match(html, /reviewers: dev-two/);
  assert.match(html, /<strong>dev-two<\/strong> approved staging: Go/);
  assert.match(html, /concurrency group <code>deploy<\/code> \(position 2 of 2\)/);
  answer.pendingDeployments[0].canApprove = false;
  assert.match(ctx.actRunWaitsHtml(answer, { now: NOW }), /You are not one of their reviewers/);
  const fork = ctx.actRunWaitsHtml({ run: run({ conclusion: 'action_required' }) }, { canWrite: true, now: NOW });
  assert.match(fork, /data-act="approve-fork"/);
  assert.doesNotMatch(ctx.actRunWaitsHtml({ run: run({ conclusion: 'action_required' }) }, { canWrite: false, now: NOW }), /data-act="approve-fork"/);
});

test("a run's head: attempts, Re-run jobs once it has finished, Cancel while it runs, only for those who may", () => {
  const done = ctx.actRunHeadHtml({ run: run(), attempt: 2, attempts: 3 }, { canWrite: true, now: NOW });
  assert.match(done, /Attempt #2/);
  assert.match(done, /data-act="rerun-menu"/);
  assert.doesNotMatch(done, /data-act="cancel-run"/);
  assert.match(ctx.actRunHeadHtml({ run: run(), attempt: 3, attempts: 3 }, { canWrite: true }), /Latest #3/);
  const running = ctx.actRunHeadHtml({ run: run({ status: 'in_progress', conclusion: null }), attempt: 1, attempts: 1 }, { canWrite: true });
  assert.match(running, /data-act="cancel-run"/);
  assert.doesNotMatch(running, /rerun-menu|attempt-menu/);
  assert.doesNotMatch(ctx.actRunHeadHtml({ run: run(), attempt: 1, attempts: 1 }, { canWrite: false }), /rerun-menu|cancel-run/);
});

test("Usage lists each job's run time and the total", () => {
  const html = ctx.actUsageHtml({ jobs: [job(1, 'a'), job(2, 'b', { startedAt: null, completedAt: null })] }, NOW);
  assert.match(html, /a<\/span><span role="cell">1m 0s/);
  assert.match(html, /b<\/span><span role="cell">–/);
  assert.match(html, /act-tfoot[^]*1m 0s/);
});

// --- A job ---

test("a log's groups start closed, the search opens them and marks what it finds, timestamps show on demand", () => {
  const text = '2026-01-10T11:00:01.0000000Z ##[group]Run npm test\n2026-01-10T11:00:02.0000000Z inside the group\n2026-01-10T11:00:03.0000000Z ##[endgroup]\n2026-01-10T11:00:04.0000000Z ##[error]Process completed with exit code 1.\n';
  const closed = ctx.actLogHtml(text, { stepKey: '31/3' });
  assert.match(closed, /data-act="log-group" data-step-key="31\/3" data-line="0"/);
  assert.match(closed, /▸ Run npm test/);
  assert.doesNotMatch(closed, /inside the group/);
  assert.match(closed, /act-log--error/);
  assert.doesNotMatch(closed, /act-log-time/);
  const open = ctx.actLogHtml(text, { stepKey: '31/3', open: new Set([0]), timestamps: true });
  assert.match(open, /▾ Run npm test/);
  assert.match(open, /inside the group/);
  // The time on this computer's clock, GitHub's own in the tooltip.
  const local = new Date('2026-01-10T11:00:02Z');
  const two = (n) => String(n).padStart(2, '0');
  assert.ok(open.includes(`<span class="act-log-time" title="2026-01-10T11:00:02.0000000Z">${two(local.getHours())}:${two(local.getMinutes())}:${two(local.getSeconds())}</span>`));
  const found = ctx.actLogHtml(text, { stepKey: '31/3', search: 'INSIDE' });
  assert.match(found, /<mark class="act-hit">inside<\/mark> the group/);
  const long = Array.from({ length: 4100 }, (_, i) => `line ${i}`).join('\n');
  const end = ctx.actLogHtml(long);
  assert.match(end, /The first 100 lines are left out/);
  assert.match(end, /line 4099/);
  assert.doesNotMatch(end, />line 99</);
});

test("a job's steps: the one running offers GitHub's live log, a finished one its log or a retry", () => {
  const data = repoData();
  const theJob = job(31, 'test', {
    status: 'in_progress',
    conclusion: null,
    completedAt: null,
    steps: [
      { number: 1, name: 'Set up job', status: 'completed', conclusion: 'success', startedAt: '2026-01-10T11:00:00Z', completedAt: '2026-01-10T11:00:02Z' },
      { number: 2, name: 'Run tests', status: 'in_progress', conclusion: null, startedAt: '2026-01-10T11:00:02Z', completedAt: null },
      { number: 3, name: 'Upload', status: 'completed', conclusion: 'failure' },
    ],
  });
  data.openSteps.set('31', new Set([1, 2, 3]));
  data.stepLogs.set('31/1', { text: 'hello\n', truncated: false });
  data.stepLogs.set('31/3', { error: 'GitHub said no' });
  const html = ctx.actStepsHtml(theJob, data, { now: NOW });
  assert.match(html, /data-step-log="31\/1"/);
  assert.match(html, /This step is running/);
  assert.match(html, /Follow live on GitHub/);
  assert.match(html, /GitHub said no <button[^>]*data-act="step-log-retry" data-step="3"/);
  assert.match(html, /aria-expanded="true"/);
});

test("a job's head says how it went and offers Re-run only once the run has finished, to those who may", () => {
  const done = ctx.actJobHeadHtml(job(31, 'test', { runnerName: 'GitHub Actions 7', runnerGroup: 'GitHub Actions', labels: ['ubuntu-latest'] }), run(), { canWrite: true, now: NOW });
  assert.match(done, /succeeded .* in 1m 0s/);
  assert.match(done, /data-act="rerun-job" data-id="31"/);
  assert.match(done, /Runner: GitHub Actions 7 · GitHub Actions · <span class="act-label">ubuntu-latest<\/span>/);
  assert.doesNotMatch(ctx.actJobHeadHtml(job(31, 'test'), run({ status: 'in_progress', conclusion: null }), { canWrite: true, now: NOW }), /rerun-job/);
  assert.doesNotMatch(ctx.actJobHeadHtml(job(31, 'test'), run(), { canWrite: false, now: NOW }), /rerun-job/);
});

// --- Management ---

test('caches: their total, a delete for those who may write, and an empty list in words', () => {
  const data = repoData();
  data.caches.entry.data = { caches: [{ id: 44, key: 'npm-linux-abc', ref: 'refs/heads/main', version: 'v', size: 4 * 1024 * 1024, lastAccessedAt: '2026-01-10T10:00:00Z' }], total: 1, perPage: 30, usage: { count: 1, size: 4 * 1024 * 1024 } };
  const html = ctx.actCachesHtml(data, { now: NOW });
  assert.match(html, /1 cache · 4 MB in all/);
  assert.match(html, /data-act="cache-delete" data-id="44"/);
  assert.match(html, /<span class="act-branch">main<\/span>/);
  data.repo.canWrite = false;
  assert.doesNotMatch(ctx.actCachesHtml(data, { now: NOW }), /cache-delete/);
  data.caches.entry.data = { caches: [], total: 0, usage: null };
  assert.match(ctx.actCachesHtml(data), /This repository has no caches/);
  data.caches.opts.key = 'npm';
  assert.match(ctx.actCachesHtml(data), /No caches match/);
});

test('runners: their admins see them, Idle, Active or Offline; anyone else is told why not', () => {
  const data = repoData();
  data.runners.data = { admin: false, runners: [] };
  assert.match(ctx.actRunnersHtml(data), /to its admins only/);
  assert.doesNotMatch(ctx.actRunnersHtml(data), /New self-hosted runner/);
  data.runners.data = {
    admin: true,
    runners: [
      {
        id: 1,
        name: 'mac-mini',
        os: 'macOS',
        status: 'idle',
        labels: [
          { name: 'self-hosted', custom: false },
          { name: 'gpu', custom: true },
        ],
      },
      { id: 2, name: 'old', os: 'Linux', status: 'offline', labels: [] },
    ],
  };
  const html = ctx.actRunnersHtml(data);
  assert.match(html, /act-runner-status--idle">● Idle/);
  assert.match(html, /act-runner-status--offline">● Offline/);
  assert.match(html, /act-label act-label--custom">gpu/);
  assert.match(html, /New self-hosted runner/);
});

test('deployments: a log on GitHub Actions opens in the view, another one as a page', () => {
  const data = repoData();
  data.deployments.entry.data = {
    totalCount: 2,
    hasNextPage: true,
    endCursor: 'c2',
    environments: [{ id: 5, name: 'production', active: { id: 81, ref: 'main', sha: SHA, createdAt: '2026-01-09T00:00:00Z', creator: 'dev-one', environmentUrl: 'https://widgets.example' } }],
    deployments: [
      { id: 81, environment: 'production', state: 'active', status: 'success', ref: 'main', sha: SHA, creator: 'dev-one', createdAt: '2026-01-09T00:00:00Z', actions: { runId: 900, jobId: 31 }, logUrl: 'https://github.com/acme/widgets/actions/runs/900/job/31' },
      { id: 80, environment: 'production', state: 'inactive', status: 'inactive', ref: 'main', sha: SHA, actions: null, logUrl: 'https://ci.example/80' },
    ],
  };
  const html = ctx.actDeploymentsHtml(data, { now: NOW });
  assert.match(html, /data-act="deploy-log" data-run="900" data-job="31"/);
  assert.match(html, /data-act="link-view" data-url="https:\/\/ci.example\/80"/);
  assert.match(html, /Active deployments/);
  assert.match(html, /data-act="deploy-more"/);
  assert.equal(ctx.actDeploymentState({ state: 'active' }).bucket, 'success');
  assert.equal(ctx.actDeploymentState({ state: 'inactive', status: 'failure' }).bucket, 'failure');
});
