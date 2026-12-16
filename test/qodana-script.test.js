// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/qodana.mjs: the local Qodana scan of the files git knows.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = (name) => import(pathToFileURL(path.join(__dirname, '..', 'scripts', name)).href);

function repository(t, files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-script-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
  const git = spawnSync('git', ['init', '-q', dir], { env });
  assert.equal(git.status, 0);
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const present = { status: 0, stdout: '', stderr: '' };
const absent = { status: null, stdout: '', stderr: '' };

test('the prerequisites that are missing are all named at once', async () => {
  const { missingPrerequisites } = await load('qodana.mjs');
  const without = (...names) => (command) => (names.includes(command) ? absent : present);

  assert.deepEqual(missingPrerequisites(without()), []);
  const missing = missingPrerequisites(without('docker', 'qodana'));
  assert.equal(missing.length, 2);
  assert.match(missing[0], /^Docker/);
  assert.match(missing[1], /qodana CLI/);
  assert.deepEqual(missingPrerequisites(without('git')), ['git']);
});

test('a qodana CLI older than the image of qodana.yaml is a missing prerequisite', async () => {
  const { missingPrerequisites, outdatedCli } = await load('qodana.mjs');
  const yaml = 'version: "1.0"\nimage: jetbrains/qodana-js:2026.3@sha256:abc\n';
  const cli = (version) => (command) => ({ status: 0, stdout: command === 'qodana' ? `qodana version ${version}\n\n!  New version available\n` : '', stderr: '' });

  assert.equal(outdatedCli('qodana version 2026.3.3', yaml), undefined);
  assert.equal(outdatedCli('qodana version 2026.3.0', yaml), undefined);
  assert.equal(outdatedCli('qodana version 2027.1.0', yaml), undefined);
  assert.equal(outdatedCli('qodana version 2026.2.0', 'image: x/y:2026.2'), undefined);
  assert.equal(outdatedCli('qodana version 2026.2.0', yaml), 'the qodana CLI 2026.3 or newer, for the image of qodana.yaml (this one is 2026.2.0)');
  assert.equal(outdatedCli('qodana version 2025.9.9', yaml)?.includes('2025.9.9'), true);
  assert.equal(outdatedCli('qodana', yaml), undefined);
  assert.equal(outdatedCli('qodana version 2026.2.0', 'linter: jetbrains/qodana-js'), undefined);
  assert.deepEqual(missingPrerequisites(cli('2026.3.3'), yaml), []);
  assert.deepEqual(missingPrerequisites(cli('2026.2.0'), yaml), ['the qodana CLI 2026.3 or newer, for the image of qodana.yaml (this one is 2026.2.0)']);
  assert.deepEqual(missingPrerequisites(cli('2026.2.0')), []);
});

test('the scan reads a copy of the files git knows: no .env, no build output, no earlier results', async (t) => {
  const { knownFiles, copyFiles } = await load('qodana.mjs');
  const root = repository(t, {
    '.gitignore': 'out/\n.env\n',
    'src/a.ts': 'a',
    'src/deep/b.ts': 'b',
    'out/built.js': 'built',
    '.env': 'QODANA_TOKEN=secret',
    '.env.local': 'secret',
    'config/.env': 'secret',
    '.qodana/results/qodana.sarif.json': '{}',
    'gone.txt': 'gone',
  });
  fs.symlinkSync('a.ts', path.join(root, 'src', 'link.ts'));
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
  assert.equal(spawnSync('git', ['-C', root, 'add', 'src/a.ts', 'gone.txt']).status, 0);
  fs.rmSync(path.join(root, 'gone.txt'));

  const files = knownFiles(root);
  assert.deepEqual([...files].sort(), ['.gitignore', 'gone.txt', 'src/a.ts', 'src/deep/b.ts', 'src/link.ts']);

  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-copy-'));
  t.after(() => {
    fs.rmSync(dest, { recursive: true, force: true });
  });
  assert.equal(copyFiles({ root, dest, files: [...files, 'src'] }), 4);
  assert.equal(fs.readFileSync(path.join(dest, 'src/deep/b.ts'), 'utf8'), 'b');
  assert.equal(fs.readlinkSync(path.join(dest, 'src/link.ts')), 'a.ts');
  assert.ok(!fs.existsSync(path.join(dest, 'gone.txt')));
  assert.deepEqual(fs.readdirSync(dest).sort(), ['.gitignore', 'src']);
});

test('the copy is committed as a repository of its own, ignored files included', async (t) => {
  const { commitCopy } = await load('qodana.mjs');
  const { run } = await load('run-program.mjs');
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-commit-'));
  t.after(() => {
    fs.rmSync(dest, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(dest, '.gitignore'), 'kept.txt\n');
  fs.writeFileSync(path.join(dest, 'kept.txt'), 'k');

  commitCopy(dest);
  assert.deepEqual(run('git', ['-C', dest, 'ls-files']).stdout.trim().split('\n'), ['.gitignore', 'kept.txt']);
  assert.equal(run('git', ['-C', dest, 'rev-parse', '--verify', 'HEAD']).status, 0);

  const failing = (command, args) => ({ status: args.includes('add') ? 1 : 0, stdout: '', stderr: 'no index\n' });
  assert.throws(() => commitCopy(dest, failing), /^Error: git add failed in the copy: no index$/);
});

test('knownFiles says why git failed', async (t) => {
  const { knownFiles } = await load('qodana.mjs');
  const notRepository = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-none-'));
  t.after(() => {
    fs.rmSync(notRepository, { recursive: true, force: true });
  });
  const failing = () => ({ status: 128, stdout: '', stderr: 'fatal: not a git repository\n' });

  assert.throws(() => knownFiles(notRepository, failing), /git ls-files failed in .*: fatal: not a git repository$/);
});

test('the scan gets the token in its environment, without the Infisical settings', async () => {
  const { scanEnvironment, scanArguments } = await load('qodana.mjs');
  const env = scanEnvironment({ PATH: '/bin', INFISICAL_CLIENT_ID: 'x', INFISICAL_URL: 'y', QODANA_TOKEN: 'old' }, 'new');

  assert.deepEqual(env, { PATH: '/bin', QODANA_TOKEN: 'new' });
  const args = scanArguments({ project: '/p', results: '/r', cache: '/c', extra: ['--fail-threshold', '0'] });
  assert.deepEqual(args, ['scan', '--project-dir', '/p', '--results-dir', '/r', '--cache-dir', '/c', '--fail-threshold', '0']);
  assert.ok(!args.includes('new'));
});

test('copyCoverage copies the merged lcov report, which git ignores, and says when there is none', async (t) => {
  const { copyCoverage, COVERAGE } = await load('qodana.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-qodana-coverage-'));
  const dest = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-qodana-coverage-copy-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
    fs.rmSync(dest, { recursive: true, force: true });
  });

  assert.equal(copyCoverage({ root, dest }), false);
  assert.equal(fs.existsSync(path.join(dest, 'coverage')), false);
  fs.mkdirSync(path.dirname(path.join(root, COVERAGE)), { recursive: true });
  fs.writeFileSync(path.join(root, COVERAGE), 'TN:\n');
  assert.equal(copyCoverage({ root, dest }), true);
  assert.equal(fs.readFileSync(path.join(dest, COVERAGE), 'utf8'), 'TN:\n');
});

test('the baseline of the repository has no result: nothing is tolerated', () => {
  const baseline = JSON.parse(fs.readFileSync(path.join(__dirname, '..', '.qodana-baseline.sarif.json'), 'utf8'));
  assert.deepEqual(baseline.runs.map((run) => run.results), [[]]);
});

test('the scan passes the baseline file when there is one, unless it is given another', async (t) => {
  const { withBaseline, BASELINE } = await load('qodana.mjs');
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-qodana-baseline-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));

  assert.deepEqual(withBaseline(root, ['--x']), ['--x'], 'no baseline file: nothing added');
  fs.writeFileSync(path.join(root, BASELINE), '{}');
  assert.deepEqual(withBaseline(root, ['--x']), ['--baseline', BASELINE, '--x']);
  assert.deepEqual(withBaseline(root, ['--baseline', 'other.sarif.json']), ['--baseline', 'other.sarif.json']);
});

// main reads the process environment for the token: no Infisical setting of the machine may reach these tests.
function cleanEnvironment(t, set = {}) {
  const saved = { ...process.env };
  t.after(() => {
    for (const name of Object.keys(process.env)) delete process.env[name];
    Object.assign(process.env, saved);
  });
  for (const name of Object.keys(process.env)) if (name.startsWith('INFISICAL_') || name === 'QODANA_TOKEN') delete process.env[name];
  Object.assign(process.env, set);
}

test('main: a missing prerequisite or token stops it before any scan', async (t) => {
  const { main } = await load('qodana.mjs');
  cleanEnvironment(t);
  const errors = [];
  t.mock.method(console, 'error', (line) => errors.push(line));
  const root = repository(t, { 'qodana.yaml': 'version: "1.0"\n' });
  const scan = () => assert.fail('no scan');

  assert.equal(await main([], { root, scan, run: () => absent }), 1);
  assert.match(errors.at(-1), /missing prerequisites:\n {2}- git\n {2}- Docker.*\n {2}- the qodana CLI/);

  assert.equal(await main([], { root, scan, run: () => present }), 1);
  assert.match(errors.at(-1), /^qodana: No QODANA_TOKEN/);
});

test('main: scans a copy with the token in the environment of the scan, then removes the copy', async (t) => {
  const { main } = await load('qodana.mjs');
  const { run } = await load('run-program.mjs');
  cleanEnvironment(t);
  const errors = [];
  t.mock.method(console, 'error', (line) => errors.push(line));
  const root = repository(t, { '.env': 'QODANA_TOKEN=qdn-file\n', 'src/a.ts': 'a', '.gitignore': '.env\n.qodana/\n', 'qodana.yaml': 'version: "1.0"\n' });
  const seen = [];
  // The programs that are not git are there; git is real.
  const runProgram = (command, args) => (command === 'git' && args[0] === '-C' ? run(command, args) : present);
  const scan = (args, token) => {
    const copy = args[args.indexOf('--project-dir') + 1];
    seen.push({ args, token, files: fs.readdirSync(copy).sort(), copy });
    return 255;
  };

  assert.equal(await main(['--fail-threshold', '0'], { root, run: runProgram, scan }), 255);
  const [only] = seen;
  assert.equal(only.token, 'qdn-file');
  assert.deepEqual(only.files, ['.git', '.gitignore', 'qodana.yaml', 'src']);
  assert.deepEqual(only.args.slice(-2), ['--fail-threshold', '0']);
  assert.ok(!fs.existsSync(only.copy));
  assert.ok(fs.existsSync(path.join(root, '.qodana', 'results')));
  assert.ok(fs.existsSync(path.join(root, '.qodana', 'cache')));
  assert.deepEqual(errors.slice(0, 2), ['qodana: QODANA_TOKEN from the .env file', 'qodana: scanning a copy of 3 files; results in .qodana/results']);
  assert.match(errors[2], /^qodana: no coverage\/lcov\.info, so the coverage threshold cannot be met: run npm run test:coverage/);
  assert.ok(!JSON.stringify(errors).includes('qdn-file'));
});

test('main: the merged coverage report goes into the copy, and nothing is said about it', async (t) => {
  const { main } = await load('qodana.mjs');
  const { run } = await load('run-program.mjs');
  cleanEnvironment(t, { QODANA_TOKEN: 'qdn-env' });
  const errors = [];
  t.mock.method(console, 'error', (line) => errors.push(line));
  const root = repository(t, { 'src/a.ts': 'a', '.gitignore': 'coverage/\n.qodana/\n', 'coverage/lcov.info': 'TN:\n', 'qodana.yaml': 'version: "1.0"\n' });
  const runProgram = (command, args) => (command === 'git' && args[0] === '-C' ? run(command, args) : present);
  let covered;
  const scan = (args) => {
    covered = fs.readFileSync(path.join(args[args.indexOf('--project-dir') + 1], 'coverage', 'lcov.info'), 'utf8');
    return 0;
  };

  assert.equal(await main([], { root, run: runProgram, scan }), 0);
  assert.equal(covered, 'TN:\n');
  assert.ok(!errors.some((line) => line.includes('no coverage')));
});

/** A folder of stand-in programs for the PATH: each name maps to the body of a shell script. */
function programs(t, scripts) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-bin-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  for (const [name, body] of Object.entries(scripts)) fs.writeFileSync(path.join(dir, name), `#!/bin/sh\n${body}\n`, { mode: 0o755 });
  return dir;
}

const QODANA = [
  'if [ "$1" = "--version" ]; then echo "qodana version 2099.1.0"; exit 0; fi',
  'printf \'%s\\n\' "$@" > "$QODANA_TEST_LOG"',
  'if [ -n "$QODANA_TOKEN" ]; then echo "token: yes" >> "$QODANA_TEST_LOG"; fi',
  'env | grep -c "^INFISICAL_" >> "$QODANA_TEST_LOG"',
  'if [ -n "$QODANA_TEST_KILL" ]; then kill -9 $$; fi',
  'exit 7',
].join('\n');

function cli(root, bin, extra = {}) {
  const env = { PATH: `${bin}:/usr/bin:/bin`, HOME: root, QODANA_TOKEN: 'qdn-cli', QODANA_TEST_LOG: path.join(root, 'scan.log'), ...extra };
  return spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'qodana.mjs'), '--fail-threshold', '0'], { cwd: root, env, encoding: 'utf8' });
}

test('the command line scans the repository it runs in, with the qodana of the PATH and the token in its environment, and answers its status', (t) => {
  const root = repository(t, { 'qodana.yaml': 'version: "1.0"\nimage: jetbrains/qodana-js:2026.3\n', 'src/a.ts': 'a' });
  const bin = programs(t, { docker: 'exit 0', qodana: QODANA });
  const done = cli(root, bin, { INFISICAL_TEST_SETTING: '' });
  assert.equal(done.status, 7, done.stderr);
  assert.match(done.stderr, /^qodana: QODANA_TOKEN from the environment\n/);
  assert.ok(!done.stderr.includes('qdn-cli'));
  const log = fs.readFileSync(path.join(root, 'scan.log'), 'utf8').split('\n');
  assert.equal(log[0], 'scan');
  assert.deepEqual(log.slice(-5), ['--fail-threshold', '0', 'token: yes', '0', '']);
  assert.ok(!fs.existsSync(log[log.indexOf('--project-dir') + 1]));
});

test('the command line answers 1 when qodana is killed', (t) => {
  const root = repository(t, { 'qodana.yaml': 'version: "1.0"\n' });
  const bin = programs(t, { docker: 'exit 0', qodana: QODANA });
  assert.equal(cli(root, bin, { QODANA_TEST_KILL: '1' }).status, 1);
});

test('the command line says what went wrong and answers 1 when the scan cannot start', (t) => {
  const root = repository(t, {});
  const done = cli(root, programs(t, {}));
  assert.equal(done.status, 1);
  assert.equal(done.stderr, 'qodana: Error ENOENT\n');
});

test('the command line names the error when the folder it runs in is no repository', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'qodana-plain-'));
  t.after(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(root, 'qodana.yaml'), 'version: "1.0"\n');
  const done = cli(root, programs(t, { docker: 'exit 0', qodana: QODANA }), { GIT_CEILING_DIRECTORIES: path.dirname(root) });
  assert.equal(done.status, 1);
  assert.match(done.stderr, /\nqodana: Error\n$/);
});

test('a Ctrl-C exits with 130, through the exit listeners', async (t) => {
  const { interrupted } = await load('qodana.mjs');
  const codes = [];
  t.mock.method(process, 'exit', (code) => codes.push(code));
  interrupted();
  assert.deepEqual(codes, [130]);
});
