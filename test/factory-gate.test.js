// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gate.ts: the folder's check command run in the job's worktree, and the verdict on the branch.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runGate } = require(srcPaths.file('src/main/factory/gate.ts'));

/** A gate with every dependency faked; `over` changes parts of it. */
function setup(over = {}) {
  const runs = [];
  const clock = [1000, 4260];
  const spec = {
    worktree: '/wt', baseRef: 'origin/main', command: 'npm run check', timeoutMs: 600_000,
    protectedPaths: ['.github/**'], launch: { shell: '/bin/zsh' }, env: { A: '1' },
  };
  const deps = {
    run: async (runSpec) => { runs.push(runSpec); return over.result ?? { code: 0, stdout: 'ok\n', stderr: '', timedOut: false, cancelled: false }; },
    gitOps: {
      head: async () => 'abc123',
      changes: async () => over.changes ?? [{ status: 'M', path: 'src/a.ts' }],
      packageChanges: async () => over.pkg ?? { dependencies: false, scripts: false },
    },
    now: () => clock.shift(),
    protectedChanges: (changes, globs) => { deps.seen = { changes, globs }; return over.protected ?? []; },
  };
  return { spec: { ...spec, ...over.spec }, deps, runs };
}

test('a passing command with nothing protected and no script change passes', async () => {
  const { spec, deps, runs } = setup();
  const { report, log } = await runGate(spec, deps);
  assert.deepEqual(report, { pass: true, exitCode: 0, seconds: 3.3, commit: 'abc123', protected: [], scriptsChanged: false, logTail: 'ok' });
  assert.equal(log, 'ok\n');
  assert.deepEqual(runs, [{
    cli: 'claude', binary: 'sh', args: ['-c', 'npm run check'], cwd: '/wt', env: { A: '1' }, timeoutMs: 600_000, launch: { shell: '/bin/zsh' },
  }]);
  assert.deepEqual(deps.seen, { changes: [{ status: 'M', path: 'src/a.ts' }], globs: ['.github/**'] });
});

test('a failing command fails the gate and keeps stdout and stderr', async () => {
  const { spec, deps } = setup({ result: { code: 2, stdout: 'out\n', stderr: 'err\n', timedOut: false, cancelled: false } });
  const { report, log } = await runGate(spec, deps);
  assert.equal(report.pass, false);
  assert.equal(report.exitCode, 2);
  assert.equal(log, 'out\nerr\n');
});

test('the log tail is the last 80 lines', async () => {
  const lines = Array.from({ length: 100 }, (_, i) => `line ${i + 1}`);
  const { spec, deps } = setup({ result: { code: 0, stdout: `${lines.join('\n')}\n\n`, stderr: '', timedOut: false, cancelled: false } });
  const { report } = await runGate(spec, deps);
  const tail = report.logTail.split('\n');
  assert.equal(tail.length, 80);
  assert.equal(tail[0], 'line 21');
  assert.equal(tail[79], 'line 100');
});

test('a protected change fails the gate', async () => {
  const { spec, deps } = setup({ protected: ['.github/workflows/ci.yml'] });
  const { report } = await runGate(spec, deps);
  assert.equal(report.pass, false);
  assert.deepEqual(report.protected, ['.github/workflows/ci.yml']);
  assert.equal(report.exitCode, 0);
});

test('a change of the scripts of package.json fails the gate, a change of dependencies does not', async () => {
  const first = setup({ pkg: { dependencies: false, scripts: true } });
  const scripts = await runGate(first.spec, first.deps);
  assert.equal(scripts.report.pass, false);
  assert.equal(scripts.report.scriptsChanged, true);
  const second = setup({ pkg: { dependencies: true, scripts: false } });
  const dependencies = await runGate(second.spec, second.deps);
  assert.equal(dependencies.report.pass, true);
});

test('a command that ran out of time says so in the log', async () => {
  const { spec, deps } = setup({ spec: { timeoutMs: 90_000 }, result: { code: -1, stdout: 'partial', stderr: '', timedOut: true, cancelled: false } });
  const { report, log } = await runGate(spec, deps);
  assert.equal(report.pass, false);
  assert.equal(report.exitCode, -1);
  assert.match(log, /partial\nThe check command did not end within 90 s and was stopped\./);
});

test('an empty command fails the gate without running anything', async () => {
  for (const command of ['', '   ']) {
    const { spec, deps, runs } = setup({ spec: { command } });
    const { report, log } = await runGate(spec, deps);
    assert.equal(runs.length, 0);
    assert.equal(report.pass, false);
    assert.equal(report.exitCode, 1);
    assert.equal(log, 'No check command is set for this folder.\n');
    assert.equal(report.logTail, 'No check command is set for this folder.');
    assert.equal(report.commit, 'abc123');
  }
});

test('the command is run with the function that stops it when the caller gives one, and without it otherwise', async () => {
  const onKill = () => undefined;
  const { spec, deps, runs } = setup();
  await runGate({ ...spec, onKill }, deps);
  assert.equal(runs[0].onKill, onKill);
  const plain = setup();
  await runGate(plain.spec, plain.deps);
  assert.equal('onKill' in plain.runs[0], false);
});
