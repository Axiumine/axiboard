// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The proof of the red (src/main/checks/red-proof.ts): the changed tests run with the code of the branch and then with
// the code of its base, in a worktree of their own.
const test = require('node:test');
const assert = require('node:assert/strict');
const { execFile, spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');
const { tempDir, write, git, commit, repository } = require('./helpers/checks-repo');
const { proofDeps, read, textAt } = require('./helpers/checks-proof');

const { proveRed, planOf, ranNoTest } = require(paths.file('src/main/checks/red-proof.ts'));

const PACKAGE = JSON.stringify({ scripts: { test: 'node --test' } });
const project = () => {
  const root = repository({ 'package.json': PACKAGE, 'src/sum.js': 'old', 'src/gone.js': 'bye', 'src/name.js': 'kept text that is long enough to be seen as renamed\n' });
  write(root, { 'src/sum.js': 'new', 'src/added.js': 'added', 'test/sum.test.js': 'the test', 'src/gone.js': null });
  git(root, 'mv', 'src/name.js', 'src/renamed.js');
  return root;
};
const prove = (root, deps, command = 'npm test', onKill = () => {}) => proveRed(deps, { read: read(root), command, context: { launch: { shell: '/bin/sh' }, env: {} }, onKill });
const leftovers = () => fs.readdirSync(os.tmpdir()).filter((name) => name.startsWith(`axiboard-red-${process.pid}-`));
const seen = (tree) => Object.fromEntries(['src/sum.js', 'src/added.js', 'src/gone.js', 'src/name.js', 'src/renamed.js', 'test/sum.test.js'].map((name) => [name, textAt(tree, name)]));

test('the branch runs first, then its tests on the code of before, and the worktree goes', async () => {
  const root = project();
  const states = [];
  const { deps } = proofDeps((tree) => {
    states.push(seen(tree));
    return textAt(tree, 'src/sum.js') === 'new' ? { code: 0 } : { code: 1, stdout: 'not ok 1 - sum' };
  });
  const result = await prove(root, deps);
  assert.equal(result.outcome, 'failed-before');
  assert.equal(result.output, 'not ok 1 - sum');
  const renamed = 'kept text that is long enough to be seen as renamed\n';
  assert.deepEqual(states[0], { 'src/sum.js': 'new', 'src/added.js': 'added', 'src/gone.js': null, 'src/name.js': null, 'src/renamed.js': renamed, 'test/sum.test.js': 'the test' });
  assert.deepEqual(states[1], { 'src/sum.js': 'old', 'src/added.js': null, 'src/gone.js': 'bye', 'src/name.js': renamed, 'src/renamed.js': null, 'test/sum.test.js': 'the test' });
  assert.deepEqual(leftovers(), []);
  assert.equal(git(root, 'worktree', 'list').trim().split('\n').length, 1);
  assert.equal(textAt(root, 'src/sum.js'), 'new');
});

test('tests that pass on the code of before prove nothing, unless none of them ran', async () => {
  const passed = await prove(project(), proofDeps(() => ({ stdout: '# pass 3' })).deps);
  assert.equal(passed.outcome, 'passed-before');
  const skipped = await prove(project(), proofDeps((_tree, { index }) => ({ stdout: index === 1 ? '# pass 3' : '# pass 0\n# skipped 3' })).deps);
  assert.equal(skipped.outcome, 'cannot-check');
  assert.match(skipped.reason, /No test was run/);
});

test('a run that says nothing about the tests is a cannot-check with why, on either side', async () => {
  const cases = [
    [{ cancelled: true }, 'The run was stopped.'],
    [{ timedOut: true }, 'The command did not end within 10 minutes.'],
    [{ code: 127 }, 'The shell could not run the command.'],
    [{ code: 126 }, 'The shell could not run the command.'],
    [{ silent: true }, 'The shell could not run the command.'],
  ];
  for (const [answer, reason] of cases) {
    const now = await prove(project(), proofDeps(() => answer).deps);
    assert.deepEqual([now.outcome, now.reason], ['cannot-check', reason]);
    const before = await prove(project(), proofDeps((_tree, { index }) => (index === 1 ? {} : answer)).deps);
    assert.deepEqual([before.outcome, before.reason], ['cannot-check', reason]);
  }
  const failing = await prove(project(), proofDeps(() => ({ code: 1, stderr: 'boom' })).deps);
  assert.match(failing.reason, /fails with the code of the branch too/);
  assert.equal(failing.output, 'boom');
});

test('only the end of the output is kept, with no colours', async () => {
  const lines = Array.from({ length: 100 }, (_, i) => `\u001b[31mline ${i}\u001b[0m`).join('\n');
  const { output } = await prove(project(), proofDeps(() => ({ code: 1, stdout: lines })).deps);
  assert.equal(output.split('\n').length, 40);
  assert.ok(output.startsWith('line 60') && output.endsWith('line 99'));
});

test('no hook of the repository runs when the worktree is made or rewound', async () => {
  const root = project();
  const marker = path.join(tempDir(), 'hooked');
  write(root, { '.git/hooks/post-checkout': `#!/bin/sh\ntouch ${marker}\n` });
  // eslint-disable-next-line sonarjs/file-permissions -- git runs a hook, and tells a mode change, only of an executable file
  fs.chmodSync(path.join(root, '.git/hooks/post-checkout'), 0o755);
  await prove(root, proofDeps(() => ({})).deps);
  assert.equal(fs.existsSync(marker), false);
});

test('a worktree git cannot make is an error that says why, and nothing is left', async () => {
  const root = project();
  const { deps } = proofDeps(() => ({}));
  const broken = { ...read(root) };
  broken.report = { ...broken.report, base: { ref: 'main', commit: '00000000' } };
  await assert.rejects(proveRed(deps, { read: broken, command: 'npm test', context: { launch: {}, env: {} }, onKill() {} }), /git could not prepare the worktree: /);
  assert.deepEqual(leftovers(), []);
});

test('a folder that became a file, and a file that became a folder, are put in the worktree as they are', async () => {
  const root = repository({ 'package.json': PACKAGE, 'lib/a.js': 'a', conf: 'c' });
  write(root, { lib: null });
  write(root, { lib: 'now a file', conf: null });
  write(root, { 'conf/b.js': 'b', 'test/x.test.js': 't' });
  git(root, 'add', '-A');
  const states = [];
  const { deps } = proofDeps((tree) => {
    states.push([textAt(tree, 'lib'), textAt(tree, 'lib/a.js'), textAt(tree, 'conf'), textAt(tree, 'conf/b.js')]);
    return {};
  });
  await prove(root, deps);
  assert.deepEqual(states, [
    ['now a file', null, null, 'b'],
    [null, 'a', 'c', null],
  ]);
});

test('a submodule that was removed or changed does not stop the proof', async () => {
  const inner = repository({ 'x.js': 'x' });
  const root = repository({ 'package.json': PACKAGE, 'keep.js': '1' });
  git(root, 'checkout', '-q', 'main');
  git(root, '-c', 'protocol.file.allow=always', 'submodule', '--quiet', 'add', inner, 'vendored');
  commit(root, 'submodule');
  git(root, 'checkout', '-q', '-B', 'work', 'main');
  git(path.join(root, 'vendored'), 'commit', '-q', '--allow-empty', '-m', 'moved');
  write(root, { 'test/x.test.js': 't' });
  assert.equal((await prove(root, proofDeps(() => ({})).deps)).outcome, 'passed-before');
  git(root, 'rm', '-q', '-f', 'vendored');
  assert.equal((await prove(root, proofDeps(() => ({})).deps)).outcome, 'passed-before');
});

test('packages that would run the code of the checkout make it a cannot-check, with no run', async () => {
  const root = project();
  write(root, { '.gitignore': '.venv\n', '.venv/lib/python3.12/site-packages/__editable___shop_finder.py': `PATH = '${root}/src'\n` });
  const { deps, ran } = proofDeps(() => ({}));
  const result = await prove(root, deps);
  assert.equal(result.outcome, 'cannot-check');
  assert.match(result.reason, /editable mode/);
  assert.equal(ran.length, 0);
  assert.deepEqual(leftovers(), []);
});

test('the packages of the checkout are lent to the worktree and taken back without being touched, even when a run throws', async () => {
  const root = project();
  write(root, { '.gitignore': 'node_modules\n', 'node_modules/dep/index.js': 'dep' });
  let lent;
  const { deps } = proofDeps((tree) => {
    lent = textAt(tree, 'node_modules/dep/index.js');
    throw new Error('the shell broke');
  });
  await assert.rejects(prove(root, deps), { message: 'the shell broke' });
  assert.equal(lent, 'dep');
  assert.equal(textAt(root, 'node_modules/dep/index.js'), 'dep');
  assert.deepEqual(leftovers(), []);
});

const sh = (spec) =>
  new Promise((resolve) => {
    // eslint-disable-next-line sonarjs/no-os-command-from-path -- the Git and the shell of the computer, on throwaway folders
    execFile('sh', spec.args, { cwd: spec.cwd }, (err, stdout, stderr) => resolve({ code: err ? err.code : 0, stdout, stderr, timedOut: false, cancelled: false }));
  });

test('with a real shell and a real command the three outcomes follow what the tests check', async () => {
  const Makefile = '.PHONY: test\ntest:\n\t@sh test/check.sh\n';
  const root = repository({ Makefile, 'value.txt': 'old' });
  write(root, { 'value.txt': 'new', 'test/check.sh': 'grep -q new value.txt\n' });
  const deps = { ...proofDeps(() => ({})).deps, run: sh };
  assert.equal((await prove(root, deps, 'make test')).outcome, 'failed-before');
  write(root, { 'test/check.sh': 'true\n' });
  assert.equal((await prove(root, deps, 'make test')).outcome, 'passed-before');
});

test('the command is the one the files declare, narrowed to the changed tests where the runner takes files', () => {
  const planFor = (files, tests = ['test/a.test.js']) => planOf({ root: repository(files), report: { testFiles: tests, base: { ref: 'main', commit: 'abc' } } });
  assert.deepEqual(planFor({ 'package.json': PACKAGE }), { commands: ["npm test -- 'test/a.test.js'", 'npm test'], tests: ['test/a.test.js'], base: 'main (abc)' });
  assert.deepEqual(planFor({ 'package.json': PACKAGE, 'pnpm-lock.yaml': '' }).commands, ["pnpm test 'test/a.test.js'", 'pnpm test']);
  assert.deepEqual(planFor({ 'pytest.ini': '' }, ['test_a.py']).commands, ["pytest 'test_a.py'", 'pytest']);
  assert.deepEqual(planFor({ 'go.mod': '' }).commands, ['go test ./...']);
  assert.throws(() => planFor({ 'a.txt': '' }), { message: 'The files of this project declare no test command.' });
  assert.throws(() => planFor({ 'package.json': PACKAGE }, []), { message: 'This branch has no new or changed test.' });
});

test('a test file whose name is made to be run as a command stays a name for the shell that runs the command', () => {
  const name = 'test/$(touch hacked)\'"`;.test.js';
  const { commands } = planOf({ root: repository({ 'package.json': PACKAGE }), report: { testFiles: [name], base: {} } });
  const folder = tempDir();
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the Git and the shell of the computer, on throwaway folders
  const out = spawnSync('sh', ['-c', commands[0].replace('npm test --', 'printf %s')], { cwd: folder, encoding: 'utf8' });
  assert.equal(out.stdout, name);
  assert.deepEqual(fs.readdirSync(folder), []);
});

test('a run is told as empty only when nothing ran', () => {
  for (const output of ['# pass 0', 'ℹ pass 0', '0 passing (2ms)', 'No tests found, exiting', 'no test files found', '===== no tests ran in 0.01s =====', 'Tests:       3 skipped, 3 total', '  Tests  2 todo (2)', '== 4 skipped in 0.1s ==']) {
    assert.equal(ranNoTest(output), true, output);
  }
  for (const output of ['# pass 2\n# pass 0', 'Tests: 2 skipped, 1 passed, 3 total', '0 passing\n 1 failing', 'ok', '']) assert.equal(ranNoTest(output), false, output);
});
