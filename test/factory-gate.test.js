// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// gate.ts: the folder's check command run in the job's worktree, and the verdict on the branch.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { runGate } = require(srcPaths.file('src/main/factory/gate.ts'));
const { markerOf, shellAnswer } = require('../testing/factory-shell');

/** A gate with every dependency faked; `over` changes parts of it. */
function setup(over = {}) {
  const runs = [];
  const clock = [1000, 4260];
  const spec = {
    worktree: '/wt',
    baseRef: 'origin/main',
    command: 'npm run check',
    timeoutMs: 600_000,
    protectedPaths: ['.github/**'],
    launch: { shell: '/bin/zsh' },
    env: { A: '1' },
  };
  const deps = {
    listed: [],
    run: async (runSpec) => {
      runs.push(runSpec);
      return shellAnswer(runSpec, over.result ?? { code: 0, stdout: 'ok\n' });
    },
    gitOps: {
      head: async () => 'abc123',
      changes: async () => over.changes ?? [{ status: 'M', path: 'src/a.ts' }],
      packageChanges: async () => over.pkg ?? { dependencies: false, scripts: false },
      treeNames: async (dir, ref, folder) => {
        deps.listed.push([dir, ref, folder]);
        return over.tree ? over.tree(folder) : [];
      },
    },
    now: () => clock.shift(),
    protectedChanges: (changes, globs) => {
      deps.seen = { changes, globs };
      return over.protected ?? [];
    },
  };
  return { spec: { ...spec, ...over.spec }, deps, runs };
}

test('a passing command with nothing protected and no script change passes', async () => {
  const { spec, deps, runs } = setup();
  const { report, log } = await runGate(spec, deps);
  assert.deepEqual(report, { pass: true, exitCode: 0, seconds: 3.3, commit: 'abc123', protected: [], scriptsChanged: false, logTail: 'ok' });
  assert.equal(log, 'ok\n');
  assert.deepEqual(runs, [
    {
      cli: 'claude',
      binary: 'sh',
      args: ['-c', `echo ${markerOf(runs[0])}; echo ${markerOf(runs[0])} >&2; npm run check`],
      cwd: '/wt',
      env: { A: '1' },
      timeoutMs: 600_000,
      launch: { shell: '/bin/zsh' },
    },
  ]);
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

test("the shell's startup banner is not in the log, the report or the tail: only what the command printed is kept", async () => {
  const { spec, deps } = setup({ result: { code: 0, stdout: 'tests passed\n', stderr: 'a warning\n' } });
  const { report, log } = await runGate(spec, deps);
  assert.equal(log, 'tests passed\na warning\n');
  assert.equal(report.logTail, 'tests passed\na warning');
  assert.doesNotMatch(`${log}${report.logTail}`, /host-9|10\.1\.2\.3|axiboard-output/);
});

test('a marker line with a carriage return (a Windows shell) is found too', async () => {
  const { spec, deps } = setup();
  deps.run = async (runSpec) => {
    const marker = markerOf(runSpec);
    return { code: 0, stdout: `banner\r\n${marker}\r\nfine\r\n`, stderr: '', timedOut: false, cancelled: false };
  };
  const { log } = await runGate(spec, deps);
  assert.equal(log, 'fine\r\n');
});

test('a shell that never ran the command fails the gate, with no banner in the log, even when it exits with 0', async () => {
  for (const code of [0, 3, -1]) {
    const { spec, deps } = setup();
    deps.run = async () => ({ code, stdout: 'Welcome to host-9\n10.1.2.3\n', stderr: 'warn\n', timedOut: code === -1, cancelled: false });
    const { report, log } = await runGate(spec, deps);
    assert.equal(report.pass, false);
    assert.equal(report.exitCode, code === 0 ? 1 : code);
    assert.match(log, /^The shell did not run the command\./);
    assert.doesNotMatch(log, /host-9|10\.1\.2\.3|warn/);
  }
});

test("the repository's own protected files are protected where the base has them: read from the base commit, never from the branch", async () => {
  const files = { '': ['local.sh', '.code-caps-baseline.json', 'README.md'], scripts: ['scripts/hooks.ts', 'scripts/build.ts'], 'shared/src': [] };
  const { spec, deps } = setup({ tree: (folder) => files[folder] });
  await runGate(spec, deps);
  assert.deepEqual(deps.seen.globs, ['.github/**', '.*-baseline.json', 'scripts/hooks.ts']);
  assert.deepEqual(
    deps.listed.map(([dir, ref]) => [dir, ref]),
    [
      ['/wt', 'origin/main'],
      ['/wt', 'origin/main'],
      ['/wt', 'origin/main'],
    ],
  );
  assert.deepEqual(deps.listed.map(([, , folder]) => folder).sort(), ['', 'scripts', 'shared/src']);
});

test('a branch that adds local.sh, which the base does not have, fails the gate: it is built in, not read from the base', async () => {
  const { effectiveProtectedPaths } = require(srcPaths.file('src/common/factory/settings.ts'));
  const { protectedChanges } = require(srcPaths.file('src/common/factory/escalation.ts'));
  const { spec, deps } = setup({
    tree: () => ['package.json'],
    changes: [
      { status: 'A', path: 'local.sh' },
      { status: 'M', path: 'src/a.ts' },
    ],
  });
  deps.protectedChanges = protectedChanges;
  const { report } = await runGate({ ...spec, protectedPaths: effectiveProtectedPaths({ protectedPaths: [] }) }, deps);
  assert.deepEqual(report.protected, ['local.sh']);
  assert.equal(report.pass, false);
});

test("a repository with none of those files gets only the built-in and the folder's own protection", async () => {
  const { spec, deps } = setup({ tree: () => ['package.json', 'src/a.ts'] });
  await runGate(spec, deps);
  assert.deepEqual(deps.seen.globs, ['.github/**']);
});

test('when the base cannot be read every repository path applies, so no protection is lost', async () => {
  const { spec, deps } = setup();
  deps.gitOps.treeNames = async () => {
    throw new Error('git ls-tree failed');
  };
  await runGate(spec, deps);
  assert.deepEqual(deps.seen.globs, ['.github/**', '.*-baseline.json', 'scripts/hooks.ts', 'scripts/third-party-extra.js', 'shared/src/remote-protocol.ts']);
});
