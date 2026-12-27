// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the factory asks of git and GitHub again when the network fails (net-retry.ts), the checks of a pull request
// (github-checks.ts), and the merges that are left open for the builder (git-ops.ts), against real repositories.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { askAgain, isNetworkError } = require(srcPaths.file('src/main/factory/net-retry'));
const { createGithub } = require(srcPaths.file('src/main/factory/github'));
const { createGitOps } = require(srcPaths.file('src/main/factory/git-ops'));
const { createAwake } = require(srcPaths.file('src/main/app/factory-awake'));
const { killGroup } = require(srcPaths.file('src/main/factory/kill-group'));

const REPO = 'o/r';
const SHA = 'a'.repeat(40);

test('a network failure is told from a refusal', () => {
  for (const text of ['fatal: unable to access: Could not resolve host: github.com', 'ssh: connect to host: Operation timed out', 'dial tcp: i/o timeout', 'gh: Bad Gateway (HTTP 502)', 'fatal: early EOF']) assert.equal(isNetworkError(text), true, text);
  for (const text of ['gh: Not Found (HTTP 404)', "fatal: couldn't find remote ref main", 'permission denied']) assert.equal(isNetworkError(text), false, text);
});

test('a question is asked again while the network fails, after longer waits and at most twice', async () => {
  const waits = [];
  const sleep = async (ms) => {
    waits.push(ms);
  };
  const answers = ['connection reset', 'connection reset', 'fine'];
  assert.equal(
    await askAgain(
      async () => answers.shift(),
      (answer) => (answer === 'fine' ? null : answer),
      sleep,
    ),
    'fine',
  );
  assert.deepEqual(waits, [2000, 8000]);
  let asked = 0;
  assert.equal(
    await askAgain(
      async () => {
        asked += 1;
        return 'connection reset';
      },
      (answer) => answer,
      sleep,
    ),
    'connection reset',
  );
  assert.equal(asked, 3);
  asked = 0;
  await askAgain(
    async () => {
      asked += 1;
      return 'no such branch';
    },
    (answer) => answer,
    sleep,
  );
  assert.equal(asked, 1, 'a refusal is an answer');
});

test('with no sleep given the wait is a timer', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const answers = ['connection reset', 'fine'];
  const asked = askAgain(
    async () => answers.shift(),
    (answer) => (answer === 'fine' ? null : answer),
  );
  await new Promise((resolve) => {
    setImmediate(resolve);
  });
  t.mock.timers.tick(2000);
  assert.equal(await asked, 'fine');
});

/** A gh that answers from a list, and what it was asked. */
function gh(...answers) {
  const calls = [];
  const run = async (args) => {
    calls.push(args);
    const next = answers.shift() ?? '';
    return next instanceof Error ? { code: 1, stdout: '', stderr: next.message } : { code: 0, stdout: typeof next === 'string' ? next : JSON.stringify(next), stderr: '' };
  };
  return { github: createGithub(run, async () => {}), calls };
}

test('a read of GitHub is asked again when the network fails, a merge and a comment never are', async () => {
  const read = gh(new Error('error connecting to api.github.com'), { headRefOid: SHA, statusCheckRollup: [] });
  assert.equal((await read.github.prChecks(REPO, 7)).commit, SHA);
  assert.equal(read.calls.length, 2);
  for (const write of [(one) => one.mergePr(REPO, 7, SHA), (one) => one.commentIssue(REPO, 7, 'hello'), (one) => one.markReady(REPO, 7)]) {
    const once = gh(new Error('error connecting to api.github.com'), 'fine');
    await assert.rejects(write(once.github), /error connecting/);
    assert.equal(once.calls.length, 1);
  }
});

const run = (name, status, conclusion, more = {}) => ({ __typename: 'CheckRun', name, status, conclusion, workflowName: 'CI', detailsUrl: `https://x/actions/runs/1/job/${name.length}`, startedAt: '1', ...more });
const status = (context, state) => ({ __typename: 'StatusContext', context, state, targetUrl: 'https://x/s' });

test('the checks of a pull request come to one answer', async () => {
  const cases = [
    [[], 'none', []],
    [[run('test', 'COMPLETED', 'SUCCESS'), run('docs', 'COMPLETED', 'SKIPPED'), status('ci', 'SUCCESS')], 'pass', []],
    [[run('test', 'IN_PROGRESS', ''), run('lint', 'COMPLETED', 'FAILURE')], 'pending', ['lint']],
    [[status('ci', 'PENDING')], 'pending', []],
    [[status('ci', 'EXPECTED')], 'pending', []],
    [[run('test', 'COMPLETED', 'FAILURE'), status('ci', 'ERROR')], 'fail', ['test', 'ci']],
    // A check that ran again counts by its latest run, whatever order they come in.
    [[run('test', 'COMPLETED', 'SUCCESS', { startedAt: '2' }), run('test', 'COMPLETED', 'FAILURE')], 'pass', []],
    [[run('test', 'COMPLETED', 'FAILURE'), run('test', 'COMPLETED', 'SUCCESS', { startedAt: '2' })], 'pass', []],
    // The same name in another workflow is another check.
    [[run('test', 'COMPLETED', 'SUCCESS', { startedAt: '2' }), run('test', 'COMPLETED', 'FAILURE', { workflowName: 'Nightly' })], 'fail', ['test']],
  ];
  for (const [statusCheckRollup, state, failed] of cases) {
    const checks = await gh({ headRefOid: SHA, statusCheckRollup }).github.prChecks(REPO, 7);
    assert.deepEqual([checks.state, checks.commit, checks.failed.map((one) => one.name)], [state, SHA, failed]);
  }
  assert.equal((await gh({ headRefOid: SHA }).github.prChecks(REPO, 7)).state, 'none');
});

test('the checks of a commit are read by its id only', async () => {
  const { github, calls } = gh({ check_runs: [{ name: 'test', status: 'completed', conclusion: 'failure', details_url: 'https://x/1', started_at: '1' }] }, {});
  assert.deepEqual(await github.commitChecks(REPO, SHA), { state: 'fail', commit: SHA, failed: [{ name: 'test', url: 'https://x/1' }] });
  assert.ok(calls[0][1].includes(`commits/${SHA}/check-runs`));
  assert.equal((await github.commitChecks(REPO, SHA)).state, 'none');
  await assert.rejects(github.commitChecks(REPO, '--help'), /Not a commit id/);
});

test('the log of a failed check is its end, and only a job of GitHub Actions has one', async () => {
  const { github, calls } = gh(`start${'x'.repeat(20_000)}end\n`);
  const log = await github.checkLog(REPO, 'https://github.com/o/r/actions/runs/12/job/34');
  assert.equal(log.length, 12_000);
  assert.ok(log.endsWith('end'));
  assert.deepEqual(calls[0], ['run', 'view', '--job', '34', '-R', REPO, '--log-failed']);
  assert.equal(await github.checkLog(REPO, 'https://ci.example.test/build/1'), null);
});

const roots = [];
after(() => {
  for (const dir of roots) fs.rmSync(dir, { recursive: true, force: true });
});
const ENV = {
  PATH: process.env.PATH,
  HOME: os.tmpdir(),
  GIT_CONFIG_GLOBAL: os.devNull,
  GIT_CONFIG_SYSTEM: os.devNull,
  GIT_AUTHOR_NAME: 'T',
  GIT_AUTHOR_EMAIL: 't@example.invalid',
  GIT_COMMITTER_NAME: 'T',
  GIT_COMMITTER_EMAIL: 't@example.invalid',
};
// eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
const sh = (cwd, ...args) => cp.execFileSync('git', args, { cwd, env: ENV, encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] });
const git = async (args, cwd) => {
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the tests run the git on PATH, in a temporary repository
  const { status: code, stdout, stderr } = cp.spawnSync('git', args, { cwd, env: ENV, encoding: 'utf8' });
  return { code, stdout, stderr };
};

/** A repository whose branches `main` and `job` changed the same line. */
function conflicting() {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-keep-'));
  roots.push(repo);
  const save = (text, message) => {
    fs.writeFileSync(path.join(repo, 'a.txt'), text);
    sh(repo, 'add', '-A');
    sh(repo, 'commit', '-q', '-m', message);
  };
  sh(repo, 'init', '-q', '-b', 'main');
  save('one\n', 'first');
  sh(repo, 'checkout', '-q', '-b', 'job');
  save('job\n', 'job');
  sh(repo, 'checkout', '-q', 'main');
  save('main\n', 'main');
  sh(repo, 'checkout', '-q', 'job');
  return repo;
}

test('a conflict that is kept stays in the checkout with its files named, until it is committed or given up', async () => {
  const repo = conflicting();
  const ops = createGitOps(git);
  assert.equal(await ops.openMerge(repo), null);
  const kept = await ops.merge(repo, 'main', { keep: true });
  assert.deepEqual([kept.ok, kept.files], [false, ['a.txt']]);
  assert.match(kept.conflict, /CONFLICT/);
  assert.deepEqual(await ops.openMerge(repo), ['a.txt']);
  fs.writeFileSync(path.join(repo, 'a.txt'), 'both\n');
  sh(repo, 'add', '-A');
  assert.deepEqual(await ops.openMerge(repo), [], 'resolved, and only the commit is missing');
  await ops.abortMerge(repo);
  assert.equal(await ops.openMerge(repo), null);
  assert.equal(fs.readFileSync(path.join(repo, 'a.txt'), 'utf8'), 'job\n');
});

test('a merge that fails for another reason than a conflict leaves nothing open', async () => {
  const repo = conflicting();
  const result = await createGitOps(git).merge(repo, 'no-such-branch', { keep: true });
  assert.equal(result.ok, false);
  assert.equal('files' in result, false);
  assert.equal(await createGitOps(git).openMerge(repo), null);
});

test('a fetch and a look at the remote are asked again when the network fails, a push is not', async () => {
  const asked = [];
  const down = async (args) => {
    asked.push(args[0]);
    return { code: 128, stdout: '', stderr: 'fatal: unable to access: Could not resolve host: x' };
  };
  const ops = createGitOps(down, async () => {});
  await assert.rejects(ops.fetch('/r', ['main']));
  await assert.rejects(ops.remoteHead('/r', 'main'));
  await assert.rejects(ops.remoteRefs('/r'));
  await assert.rejects(ops.push('/r', 'job/x'));
  assert.deepEqual(asked, ['fetch', 'fetch', 'fetch', 'ls-remote', 'ls-remote', 'ls-remote', 'ls-remote', 'ls-remote', 'ls-remote', 'push']);
});

test('the computer is held awake once while something is under way, and let go at zero', () => {
  const asked = [];
  const awake = createAwake(() => ({
    start: (type) => {
      asked.push(type);
      return 3;
    },
    stop: (id) => {
      asked.push(id);
    },
  }));
  for (const underWay of [0, 1, 2, 1, 0, 0]) awake(underWay);
  assert.deepEqual(asked, ['prevent-app-suspension', 3]);
});

test('a group is killed together, and one that starts later is killed at once', () => {
  const killed = [];
  const group = killGroup();
  group.add(() => killed.push('a'));
  assert.equal(group.killed(), false);
  group.killAll();
  group.add(() => killed.push('b'));
  assert.deepEqual([killed, group.killed()], [['a', 'b'], true]);
});
