// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// actions-pending.ts: the jobs of a repository that have not started, and why
// each waits. The answers have the shapes of real REST answers, with made-up names.
const srcPaths = require('../testing/paths');
const { test, beforeEach } = require('node:test');
const assert = require('node:assert/strict');

const pr = require(srcPaths.file('pull-requests'));
const actions = require(srcPaths.file('actions'));
const pending = require(srcPaths.file('actions-pending'));

const DIR = '/code/widgets';

beforeEach(() => actions.resetCaches());

const RATE = { 'X-Ratelimit-Limit': '5000', 'X-Ratelimit-Remaining': '4990', 'X-Ratelimit-Reset': '1800000000', 'X-Ratelimit-Resource': 'core' };
function http(status, body) {
  const head = Object.entries(RATE)
    .map(([k, v]) => `${k}: ${v}\r\n`)
    .join('');
  const ok = status >= 200 && status < 300;
  return { code: ok ? 0 : 1, stdout: `HTTP/2.0 ${status} X\n${head}\r\n${JSON.stringify(body)}`, stderr: ok ? '' : `gh: HTTP ${status}` };
}
const NOT_FOUND = { ...http(404, { message: 'Not Found' }), stderr: 'gh: Not Found (HTTP 404)' };

/** gh stand-in: `routes` maps a REST path, or a `prefix*`, to an answer; the longest match wins. */
function setup(routes) {
  const calls = [];
  pr.init({
    git: { remoteList: async () => [{ name: 'origin', url: 'git@github.com:acme/widgets.git' }], configListIncludes: async () => [] },
    runGh: async (args) => {
      const apiPath = args.find((a) => /^(repos|orgs)\//.test(a)) || '';
      calls.push(apiPath);
      const keys = Object.keys(routes).filter((k) => (k.endsWith('*') ? apiPath.startsWith(k.slice(0, -1)) : apiPath === k));
      const key = keys.sort((a, b) => b.length - a.length)[0];
      return key ? routes[key] : NOT_FOUND;
    },
  });
  return calls;
}

const run = (id, extra = {}) => ({
  id,
  run_attempt: 1,
  name: 'CI',
  display_title: 'Fix the widget',
  path: '.github/workflows/ci.yml',
  event: 'push',
  status: 'queued',
  conclusion: null,
  head_branch: 'main',
  actor: { login: 'dev-one' },
  created_at: '2026-01-01T10:00:00Z',
  html_url: `https://github.com/acme/widgets/actions/runs/${id}`,
  ...extra,
});
const job = (id, extra = {}) => ({
  id,
  name: 'build',
  status: 'queued',
  created_at: '2026-01-01T10:00:05Z',
  labels: ['self-hosted', 'Linux'],
  html_url: `https://github.com/acme/widgets/actions/runs/1/job/${id}`,
  ...extra,
});
const runner = (name, status, busy, labels) => ({ id: name.length, name, status, busy, labels: labels.map((n) => ({ name: n })) });

// --- Why a job waits ---

const R = (name, online, busy, ...labels) => ({ name, online, busy, labels });

test("a job waits for approval, a concurrency group, GitHub's machines, or for its runners", () => {
  const why = (status, labels, runners, complete = true) => pending.pendingReason(status, labels, runners, complete);
  assert.equal(why('waiting', [], []), 'waiting_approval');
  assert.equal(why('action_required', [], []), 'waiting_approval');
  assert.equal(why('pending', ['self-hosted'], []), 'concurrency');
  assert.equal(why('queued', ['ubuntu-latest'], []), 'github_hosted');
  assert.equal(why('queued', ['windows-2022', 'macos-14'], []), 'github_hosted');
  assert.equal(why('queued', ['ubuntu-latest', 'gpu'], []), 'no_runner');
  assert.equal(why('queued', [], []), 'no_runner');
  assert.equal(why('queued', ['self-hosted', 'GPU'], [R('a', true, false, 'self-hosted', 'linux')]), 'no_runner');
  assert.equal(why('queued', ['self-hosted', 'GPU'], [R('a', true, false, 'self-hosted', 'linux')], false), 'unknown');
  assert.equal(why('queued', ['ubuntu-latest'], [], false), 'github_hosted');
  const fleet = [R('a', false, false, 'self-hosted', 'gpu'), R('b', true, true, 'self-hosted', 'gpu')];
  assert.equal(why('queued', ['self-hosted', 'GPU'], fleet.slice(0, 1)), 'runners_offline');
  assert.equal(why('queued', ['self-hosted', 'GPU'], fleet), 'runners_busy');
  assert.equal(why('requested', ['self-hosted'], [...fleet, R('c', true, false, 'self-hosted')]), 'idle_runner_available');
});

test("a runner of GitHub's answer: its labels are lowercase, a missing field is false or empty", () => {
  assert.deepEqual(pending.toRunner({ name: 'box', status: 'online', busy: true, labels: [{ name: 'Self-Hosted' }, null, { name: '' }, {}] }), { name: 'box', online: true, busy: true, labels: ['self-hosted'] });
  assert.deepEqual(pending.toRunner({}), { name: '', online: false, busy: false, labels: [] });
});

// --- The entries of a run ---

const CONTEXT = { runners: [R('a', true, true, 'self-hosted', 'linux')], complete: true };

test('the waiting jobs of a run are listed with their reason, the running ones are not', () => {
  const entries = pending.runEntries(
    run(1, { status: 'in_progress' }),
    [job(10, { status: 'completed' }), job(11, { status: 'in_progress' }), job(12), job(13, { status: 'requested', name: 'lint', labels: ['ubuntu-latest'], html_url: '', created_at: '' }), job(14, { status: 'waiting', labels: undefined, name: undefined })],
    CONTEXT,
  );
  assert.deepEqual(
    entries.map((e) => [e.key, e.jobId, e.job, e.state, e.reason, e.labels]),
    [
      ['1:12', 12, 'build', 'queued', 'runners_busy', ['self-hosted', 'Linux']],
      ['1:13', 13, 'lint', 'queued', 'github_hosted', ['ubuntu-latest']],
      ['1:14', 14, '', 'waiting', 'waiting_approval', []],
    ],
  );
  assert.deepEqual([entries[0].runId, entries[0].attempt, entries[0].workflow, entries[0].title, entries[0].branch, entries[0].event, entries[0].actor, entries[0].since], [1, 1, 'CI', 'Fix the widget', 'main', 'push', 'dev-one', '2026-01-01T10:00:05Z']);
  assert.equal(entries[0].url, 'https://github.com/acme/widgets/actions/runs/1/job/12');
  // A job with no link or time of its own takes the run's.
  assert.deepEqual([entries[1].url, entries[1].since], ['https://github.com/acme/widgets/actions/runs/1', '2026-01-01T10:00:00Z']);
});

test('a run that waits and has no job shows itself: queued, waiting, pending or needing approval', () => {
  const one = (extra, jobs = []) => pending.runEntries(run(2, extra), jobs, CONTEXT).map((e) => [e.key, e.jobId, e.job, e.state, e.reason]);
  assert.deepEqual(one({ status: 'queued' }), [['2', null, '', 'queued', 'no_jobs']]);
  assert.deepEqual(one({ status: 'requested' }), [['2', null, '', 'queued', 'no_jobs']]);
  assert.deepEqual(one({ status: 'waiting' }), [['2', null, '', 'waiting', 'waiting_approval']]);
  assert.deepEqual(one({ status: 'pending' }), [['2', null, '', 'pending', 'concurrency']]);
  assert.deepEqual(one({ status: 'completed', conclusion: 'action_required' }), [['2', null, '', 'approval', 'waiting_approval']]);
  assert.deepEqual(one({ status: 'queued' }, [job(1, { status: 'completed' })]), [['2', null, '', 'queued', 'no_jobs']]);
  assert.deepEqual(one({ status: 'in_progress' }), []);
  assert.deepEqual(one({ status: 'queued' }, [job(1, { status: 'in_progress' })]), []);
  assert.deepEqual(one({ status: null }), [['2', null, '', '', 'no_jobs']]);
});

test("a run's workflow is its name, else its file, and who started it is the triggering actor first", () => {
  const [byFile] = pending.runEntries(run(3, { name: undefined, display_title: undefined, path: '.github/workflows/release.yaml', event: undefined, head_branch: undefined, actor: undefined, run_attempt: undefined }), [], CONTEXT);
  assert.deepEqual([byFile.workflow, byFile.title, byFile.event, byFile.branch, byFile.actor, byFile.attempt], ['release', '', '', '', '', 1]);
  const [nameless] = pending.runEntries(run(4, { name: undefined, path: undefined, triggering_actor: { login: 'dev-two' }, actor: { login: 'dev-one' } }), [], CONTEXT);
  assert.deepEqual([nameless.workflow, nameless.actor], ['', 'dev-two']);
  const [bare] = pending.runEntries(run(5, { triggering_actor: {} }), [], CONTEXT);
  assert.equal(bare.actor, '');
});

// --- The pool of readers ---

test('mapPool answers in order and never runs more than its size at once', async () => {
  let live = 0;
  let most = 0;
  const out = await pending.mapPool([1, 2, 3, 4, 5], 2, async (n) => {
    live += 1;
    most = Math.max(most, live);
    await new Promise((resolve) => setImmediate(resolve));
    live -= 1;
    return n * 10;
  });
  assert.deepEqual(out, [10, 20, 30, 40, 50]);
  assert.equal(most, 2);
  assert.deepEqual(await pending.mapPool([], 3, async (n) => n), []);
});

// --- The page ---

const ORG = { private: true, owner: { type: 'Organization' } };
const ORG_GROUPS = {
  total_count: 1,
  runner_groups: [
    { id: 1, allows_public_repositories: true },
    { id: 2, allows_public_repositories: false },
  ],
};

const none = http(200, { total_count: 0, workflow_runs: [] });

function world(overrides = {}) {
  return {
    'repos/acme/widgets': http(200, ORG),
    'repos/acme/widgets/actions/runs?status=queued&per_page=50': http(200, { workflow_runs: [run(1), run(2, { created_at: '2026-01-01T09:00:00Z' })] }),
    'repos/acme/widgets/actions/runs?status=waiting&per_page=50': http(200, { workflow_runs: [run(3, { status: 'waiting', created_at: '2026-01-01T08:00:00Z' })] }),
    'repos/acme/widgets/actions/runs?status=in_progress&per_page=50': http(200, { workflow_runs: [run(4, { status: 'in_progress' }), run(1)] }),
    'repos/acme/widgets/actions/runs?status=pending&per_page=50': none,
    'repos/acme/widgets/actions/runs?status=requested&per_page=50': none,
    'repos/acme/widgets/actions/runs?status=action_required&per_page=50': http(200, {}),
    'repos/acme/widgets/actions/runs/1/jobs*': http(200, { total_count: 2, jobs: [job(11, { labels: ['self-hosted', 'Linux', 'ci'] }), job(12, { status: 'in_progress' })] }),
    'repos/acme/widgets/actions/runs/2/jobs*': http(200, { total_count: 1, jobs: [job(21, { labels: ['self-hosted', 'gpu'] })] }),
    'repos/acme/widgets/actions/runs/3/jobs*': http(200, { total_count: 0, jobs: [] }),
    'repos/acme/widgets/actions/runs/4/jobs*': http(200, { total_count: 1, jobs: [job(41, { status: 'completed' })] }),
    'repos/acme/widgets/actions/runners*': http(200, { total_count: 1, runners: [runner('repo-box', 'online', false, ['self-hosted', 'Linux', 'gpu'])] }),
    'orgs/acme/actions/runner-groups?*': http(200, ORG_GROUPS),
    'orgs/acme/actions/runner-groups/1/runners*': http(200, { total_count: 1, runners: [runner('org-box', 'online', true, ['self-hosted', 'Linux', 'ci'])] }),
    'orgs/acme/actions/runner-groups/2/runners*': http(200, { total_count: 0, runners: [] }),
    ...overrides,
  };
}

test('the page lists the waiting jobs, longest waiting first, each with its reason', async () => {
  const calls = setup(world());
  const result = await pending.pendingJobs(DIR, {});
  assert.equal(result.ok, true);
  assert.deepEqual([result.owner, result.repo, result.runs, result.truncated, result.runnersComplete], ['acme', 'widgets', 4, false, true]);
  assert.deepEqual(result.rate, { limit: 5000, remaining: 4990, resetAt: 1800000000000 });
  assert.deepEqual(
    result.jobs.map((j) => [j.key, j.reason, j.since]),
    [
      ['3', 'waiting_approval', '2026-01-01T08:00:00Z'],
      ['1:11', 'runners_busy', '2026-01-01T10:00:05Z'],
      ['2:21', 'idle_runner_available', '2026-01-01T10:00:05Z'],
    ],
  );
  // The group that does not serve public repositories is left out only for a public repository: this one is private.
  assert.ok(calls.some((c) => c.startsWith('orgs/acme/actions/runner-groups/2/runners')));
  assert.ok(calls.some((c) => c.startsWith('orgs/acme/actions/runner-groups?visible_to_repository=widgets')));
});

test('a public repository does not take the runners of a group closed to public repositories', async () => {
  const calls = setup(world({ 'repos/acme/widgets': http(200, { private: false, owner: { type: 'Organization' } }) }));
  const result = await pending.pendingJobs(DIR, {});
  assert.equal(result.runnersComplete, true);
  assert.ok(!calls.some((c) => c.startsWith('orgs/acme/actions/runner-groups/2/runners')));
});

test('without the right to read the runners, a job no known runner takes is unknown, not "no runner"', async () => {
  setup(world({ 'repos/acme/widgets/actions/runners*': NOT_FOUND, 'orgs/acme/actions/runner-groups?*': NOT_FOUND }));
  const result = await pending.pendingJobs(DIR, {});
  assert.equal(result.runnersComplete, false);
  assert.deepEqual(
    result.jobs.map((j) => [j.key, j.reason]),
    [
      ['3', 'waiting_approval'],
      ['1:11', 'unknown'],
      ['2:21', 'unknown'],
    ],
  );
});

test('a group whose runners cannot be read makes the list incomplete, and its runners are left out', async () => {
  setup(world({ 'orgs/acme/actions/runner-groups/1/runners*': NOT_FOUND }));
  const result = await pending.pendingJobs(DIR, {});
  assert.equal(result.runnersComplete, false);
  assert.equal(result.jobs.find((j) => j.key === '1:11').reason, 'unknown');
});

test('a repository of a user has no runner groups to read', async () => {
  const calls = setup(world({ 'repos/acme/widgets': http(200, { private: false, owner: { type: 'User' } }), 'repos/acme/widgets/actions/runners*': http(200, { total_count: 0, runners: [] }) }));
  const result = await pending.pendingJobs(DIR, {});
  assert.equal(result.runnersComplete, true);
  assert.ok(!calls.some((c) => c.startsWith('orgs/')));
  assert.equal(result.jobs.find((j) => j.key === '1:11').reason, 'no_runner');
});

test("a repository without an owner type is read as a user's", async () => {
  setup(world({ 'repos/acme/widgets': http(200, {}) }));
  assert.equal((await pending.pendingJobs(DIR, {})).runnersComplete, true);
});

test('a run whose jobs cannot be read waits as a whole run; only the newest 40 runs are looked at', async () => {
  const many = Array.from({ length: 45 }, (_, i) => run(100 + i, { created_at: `2026-01-02T00:${String(i).padStart(2, '0')}:00Z` }));
  setup(
    world({
      'repos/acme/widgets/actions/runs?status=queued&per_page=50': http(200, { workflow_runs: many }),
      'repos/acme/widgets/actions/runs?status=waiting&per_page=50': http(200, {}),
      'repos/acme/widgets/actions/runs?status=in_progress&per_page=50': none,
      'repos/acme/widgets/actions/runs/*': NOT_FOUND,
    }),
  );
  const result = await pending.pendingJobs(DIR, {});
  assert.deepEqual([result.runs, result.truncated, result.jobs.length], [40, true, 40]);
  assert.deepEqual([result.jobs[0].reason, result.jobs[0].jobId], ['no_jobs', null]);
  assert.equal(result.jobs[0].runId, 144 - 39);
});

test("what GitHub refuses comes back in the Actions view's words, with the remotes", async () => {
  setup(world({ 'repos/acme/widgets': NOT_FOUND }));
  const missing = await pending.pendingJobs(DIR, {});
  assert.deepEqual([!!missing.ok, missing.code, missing.remote], [false, 'not-found', 'origin']);
  assert.match(missing.error, /does not know this repository/);
  setup(world({ 'repos/acme/widgets/actions/runs?status=pending&per_page=50': http(403, { message: 'nope' }) }));
  const refused = await pending.pendingJobs(DIR, {});
  assert.ok(!refused.ok && refused.error);
  assert.equal(refused.remote, 'origin');
});

test('a folder with no GitHub remote gives its failure', async () => {
  pr.init({ git: { remoteList: async () => [], configListIncludes: async () => [] }, runGh: async () => NOT_FOUND });
  const result = await pending.pendingJobs(DIR, { remote: 'upstream' });
  assert.equal(result.code, 'no-github-remote');
});
