// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/semgrep.mjs: the Semgrep gate, which reads the whole repository and fails on any finding.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { spawnSync } = require('node:child_process');
const { pathToFileURL } = require('node:url');

// eslint-disable-next-line no-unsanitized/method -- the path of this repository's own script
const load = (name = 'semgrep.mjs') => import(pathToFileURL(path.join(__dirname, '..', 'scripts', name)).href);

const present = { status: 0, stdout: '', stderr: '' };
const absent = { status: null, stdout: '', stderr: '' };

function git(cwd, ...args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const identity = ['-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', '-c', 'tag.gpgsign=false'];
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
  const done = spawnSync('git', [...identity, '-c', 'core.hooksPath=/dev/null', ...args], { cwd, env, encoding: 'utf8' });
  assert.equal(done.status, 0, done.stderr);
  return done.stdout.trim();
}

/** A repository with one commit. */
function repository(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'semgrep-script-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  git(dir, 'init', '-q', '-b', 'main');
  git(dir, 'commit', '-q', '--allow-empty', '-m', 'one');
  return dir;
}

test('the options of the command line, and the usage when one is wrong', async () => {
  const { parseOptions } = await load();

  assert.deepEqual(parseOptions([]), { report: false, docker: false, output: undefined });
  const all = parseOptions(['--report', '--docker', '--output', 'out.json']);
  assert.deepEqual(all, { report: true, docker: true, output: 'out.json' });
  assert.throws(() => parseOptions(['--fast']), /^Error: Unknown option --fast\nusage: /);
  assert.throws(() => parseOptions(['--baseline', 'v1.0.0']), /^Error: Unknown option --baseline\nusage: /, 'there is no baseline');
  assert.throws(() => parseOptions(['--output']), /^Error: No value for --output\nusage: /);
});

test('the engine: a semgrep of the PATH, else Docker, else none', async () => {
  const { chooseEngine } = await load();
  const only =
    (...names) =>
    (command) =>
      names.includes(command) ? present : absent;

  assert.equal(chooseEngine({ run: only('semgrep', 'docker'), docker: false }), 'local');
  assert.equal(chooseEngine({ run: only('semgrep', 'docker'), docker: true }), 'docker');
  assert.equal(chooseEngine({ run: only('docker'), docker: false }), 'docker');
  assert.equal(chooseEngine({ run: only('semgrep'), docker: false }), 'local');
  assert.equal(chooseEngine({ run: only('semgrep'), docker: true }), undefined);
  assert.equal(chooseEngine({ run: only(), docker: false }), undefined);
});

test('a program that is not there: no status, and nothing printed', async () => {
  const { run } = await load('run-program.mjs');

  assert.deepEqual(run(path.join(os.tmpdir(), 'semgrep-script-no-such-program'), []), { status: null, stdout: '', stderr: '' });
});

test('the arguments of semgrep: the five rulesets, metrics off, and --error in all but a report', async () => {
  const { semgrepArguments, RULESETS } = await load();

  assert.deepEqual(RULESETS, ['p/typescript', 'p/javascript', 'p/react', 'p/nodejsscan', 'p/secrets']);
  const report = semgrepArguments({ report: true, jsonOutput: '/o/r.json', target: '.' });
  assert.equal(report[0], 'scan');
  assert.deepEqual(
    report.filter((arg, index) => report[index - 1] === '--config'),
    RULESETS,
  );
  assert.deepEqual(report.slice(report.indexOf('--metrics'), report.indexOf('--metrics') + 2), ['--metrics', 'off']);
  assert.deepEqual(report.slice(report.indexOf('--timeout'), report.indexOf('--timeout') + 2), ['--timeout', '30'], 'a rule has the time a long file takes');
  assert.ok(!report.includes('--error'));
  assert.equal(report.at(-1), '.');

  const gated = semgrepArguments({ report: false, jsonOutput: '/o/r.json', target: '.' });
  assert.deepEqual(gated, [...report.slice(0, -1), '--error', '.'], 'nothing else is asked, a baseline least of all');
});

test('the container: the repository, the results, and the git folder of a linked worktree at its own path', async (t) => {
  const { outsideGitDir, dockerArguments, IMAGE } = await load();
  const { run } = await load('run-program.mjs');
  const main = repository(t);
  const linked = path.join(path.dirname(main), `${path.basename(main)}-linked`);
  t.after(() => {
    fs.rmSync(linked, { recursive: true, force: true });
  });
  git(main, 'worktree', 'add', '-q', linked, '-b', 'other');

  assert.equal(outsideGitDir(main, run), undefined);
  const gitDir = outsideGitDir(linked, run);
  assert.equal(fs.realpathSync(gitDir), fs.realpathSync(path.join(main, '.git')));
  assert.equal(
    outsideGitDir(os.tmpdir(), () => ({ status: 128, stdout: '', stderr: '' })),
    undefined,
  );

  const args = dockerArguments({ root: linked, out: '/o', gitDir, semgrep: ['scan', '.'] });
  assert.deepEqual(args.slice(0, 2), ['run', '--rm']);
  assert.ok(args.includes(`${linked}:/src`) && args.includes('/o:/out') && args.includes(`${gitDir}:${gitDir}`));
  assert.ok(args.includes('GIT_CONFIG_VALUE_0=*'));
  assert.deepEqual(args.slice(-4), [IMAGE, 'semgrep', 'scan', '.']);
  assert.match(IMAGE, /^semgrep\/semgrep:\d+\.\d+\.\d+@sha256:[0-9a-f]{64}$/);
  assert.equal(dockerArguments({ root: '/r', out: '/o', gitDir: undefined, semgrep: [] }).filter((arg) => arg === '-v').length, 2);
});

test('the container runs as the user of this computer, and as its own where there is none (Windows)', async (t) => {
  const { dockerArguments } = await load();
  const given = { root: '/r', out: '/o', gitDir: undefined, semgrep: [] };
  const args = dockerArguments(given);
  assert.equal(args[args.indexOf('--user') + 1], `${process.getuid()}:${process.getgid()}`);
  assert.equal(dockerArguments({ ...given, asUser: false }).includes('--user'), false);
  t.mock.property(process, 'getuid', undefined);
  assert.equal(dockerArguments(given).includes('--user'), false);
});

test('the probe: only a refusal to write says that this user is nobody in the container', async () => {
  const { writesAsUser, IMAGE } = await load();
  const asked = [];
  const answer = (status) => (command, args) => {
    asked.push([command, ...args]);
    return { status, stdout: '', stderr: '' };
  };

  assert.equal(writesAsUser('/o', answer(0)), true);
  assert.equal(writesAsUser('/o', answer(1)), false);
  assert.equal(writesAsUser('/o', answer(125)), true, 'Docker could not run it');
  assert.equal(writesAsUser('/o', answer(null)), true, 'it took too long');
  assert.ok(asked[0].includes('--user') && asked[0].includes('/o:/out') && asked[0].includes(IMAGE));
});

test('the summary: the count, the rules by count, the time, and what could not be read', async () => {
  const { summarize } = await load();
  const results = [{ check_id: 'b.rule' }, { check_id: 'a.rule' }, { check_id: 'b.rule' }, { check_id: 'a.other' }];

  assert.deepEqual(summarize({ results, errors: [] }, { seconds: 1.26 }), ['semgrep: 4 finding(s), in 1.3s', '     2  b.rule', '     1  a.other', '     1  a.rule']);
  const gated = summarize({ results: [], errors: [{}, {}] }, { seconds: 0 });
  assert.deepEqual(gated, ['semgrep: 0 finding(s), in 0.0s', 'semgrep: 2 file(s) or rule(s) could not be scanned (a syntax Semgrep does not read, a timeout)']);
});

// main, with a repository, a fake engine and a fake scan that writes the result the engine would.
function harness(t, { status = 1, results = [{ check_id: 'x.rule' }], write = true, engines = ['semgrep'], rootless = false } = {}) {
  const root = repository(t);
  const calls = [];
  const lines = [];
  t.mock.method(console, 'error', (line) => lines.push(line));
  const runProgram = (command, args) => {
    if (command === 'git') return realGit(command, args);
    if (rootless && args[0] === 'run') return { status: 1, stdout: '', stderr: 'touch: /out/probe: Permission denied' };
    return engines.includes(command) ? present : absent;
  };
  const scan = (command, args, quiet) => {
    calls.push({ command, args, quiet });
    if (args[0] === 'pull') return 0;
    // semgrep writes where --json-output says; in the container, into the folder mounted at /out.
    const mount = args.find((arg) => arg.endsWith(':/out'));
    const file = mount === undefined ? args.at(args.indexOf('--json-output') + 1) : `${mount.slice(0, -':/out'.length)}/result.json`;
    if (write) fs.writeFileSync(file, JSON.stringify({ results, errors: [] }));
    return status;
  };
  let ticks = 0;
  return { root, calls, lines, deps: { root, run: runProgram, scan, now: () => (ticks += 1000) } };
}

function realGit(command, args) {
  const env = Object.fromEntries(Object.entries(process.env).filter(([name]) => !name.startsWith('GIT_')));
  const done = spawnSync(command, args, { env, encoding: 'utf8' });
  return { status: done.status, stdout: done.stdout ?? '', stderr: done.stderr ?? '' };
}

test('main: a finding fails the run, and the summary says which', async (t) => {
  const { main } = await load();
  const { calls, lines, deps } = harness(t);

  assert.equal(await main([], deps), 1);
  assert.equal(calls[0].command, 'semgrep');
  assert.deepEqual(calls[0].args.slice(-2), ['--error', '.']);
  assert.equal(calls[0].quiet, false);
  assert.deepEqual(lines, ['semgrep: 1 finding(s), in 1.0s\n     1  x.rule']);
});

test('main: no finding passes, and --output keeps the result', async (t) => {
  const { main } = await load();
  const { deps } = harness(t, { status: 0, results: [] });
  const output = path.join(os.tmpdir(), `semgrep-output-${process.pid}.json`);
  t.after(() => {
    fs.rmSync(output, { force: true });
  });

  assert.equal(await main(['--output', output], deps), 0);
  assert.deepEqual(JSON.parse(fs.readFileSync(output, 'utf8')), { results: [], errors: [] });
});

test('main: --report counts every finding, quietly, and never fails', async (t) => {
  const { main } = await load();
  const { calls, lines, deps } = harness(t, { status: 0 });

  assert.equal(await main(['--report'], deps), 0);
  assert.equal(calls[0].quiet, true);
  assert.ok(!calls[0].args.includes('--error'));
  assert.match(lines[0], /^semgrep: 1 finding\(s\), in 1\.0s/);
});

test('main: on a runner of GitHub Actions the result folder is in RUNNER_TEMP, which the container shares, and it is gone after', async (t) => {
  const { main } = await load();
  const { calls, deps } = harness(t, { engines: ['docker'] });
  const given = process.env.RUNNER_TEMP;
  const runnerTemp = fs.mkdtempSync(path.join(os.tmpdir(), 'semgrep-runner-'));
  t.after(() => {
    if (given === undefined) delete process.env.RUNNER_TEMP;
    else process.env.RUNNER_TEMP = given;
    fs.rmSync(runnerTemp, { recursive: true, force: true });
  });
  const mountOf = (call) => call.args.find((arg) => arg.endsWith(':/out')).slice(0, -':/out'.length);

  process.env.RUNNER_TEMP = runnerTemp;
  assert.equal(await main(['--docker'], deps), 1);
  assert.equal(path.dirname(mountOf(calls.at(-1))), runnerTemp);
  assert.deepEqual(fs.readdirSync(runnerTemp), []);

  delete process.env.RUNNER_TEMP;
  assert.equal(await main(['--docker'], deps), 1);
  assert.equal(path.dirname(mountOf(calls.at(-1))), os.tmpdir());
});

test('main: the container runs when there is no semgrep, or when --docker asks', async (t) => {
  const { main } = await load();
  const { calls, deps } = harness(t, { engines: ['docker', 'semgrep'] });

  assert.equal(await main(['--docker'], deps), 1);
  assert.deepEqual(
    calls.map((call) => [call.command, call.args[0]]),
    [
      ['docker', 'pull'],
      ['docker', 'run'],
    ],
  );
  assert.ok(calls[1].args.includes('/out/result.json') && calls[1].args.includes('--user'));
});

test('main: where Docker runs without root, the container runs as its own user', async (t) => {
  const { main } = await load();
  const { calls, deps } = harness(t, { engines: ['docker'], status: 0, results: [], rootless: true });

  assert.equal(await main(['--docker'], deps), 0);
  assert.ok(calls[1].args.includes('/out/result.json') && !calls[1].args.includes('--user'));
});

test('main: a run that cannot be made says why and exits 2', async (t) => {
  const { main } = await load();
  const none = harness(t, { engines: [] });
  assert.equal(await main([], none.deps), 2);
  assert.match(none.lines.at(-1), /^semgrep: neither semgrep .* nor Docker/);
  assert.equal(await main(['--docker'], none.deps), 2);
  assert.match(none.lines.at(-1), /Docker is not installed/);

  const crashed = harness(t, { write: false, status: 0 });
  assert.equal(await main([], crashed.deps), 2);
  assert.match(crashed.lines.at(-1), /no result: semgrep exited with 0/);
  const failed = harness(t, { write: false, status: 7 });
  assert.equal(await main([], failed.deps), 7);

  await assert.rejects(main(['--fast'], failed.deps), /Unknown option --fast/);
});

/** Runs the command line with a stand-in semgrep on the PATH: `body` is its shell script after --version. */
function semgrepCli(t, args, body) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'semgrep-cli-'));
  t.after(() => {
    fs.rmSync(dir, { recursive: true, force: true });
  });
  const lines = ['#!/bin/sh', 'if [ "$1" = "--version" ]; then echo 1.0.0; exit 0; fi', 'out=""; while [ $# -gt 0 ]; do if [ "$1" = "--json-output" ]; then out="$2"; fi; shift; done', body];
  fs.mkdirSync(path.join(dir, 'bin'));
  fs.writeFileSync(path.join(dir, 'bin', 'semgrep'), `${lines.join('\n')}\n`, { mode: 0o755 });
  const env = { PATH: `${path.join(dir, 'bin')}:/usr/bin:/bin`, HOME: dir };
  return spawnSync(process.execPath, [path.join(__dirname, '..', 'scripts', 'semgrep.mjs'), ...args], { cwd: dir, env, encoding: 'utf8' });
}

test('the command line runs the semgrep of the PATH and answers its status', (t) => {
  const done = semgrepCli(t, [], 'printf \'{"results":[],"errors":[]}\' > "$out"; exit 0');
  assert.equal(done.status, 0, done.stderr);
  assert.match(done.stderr, /^semgrep: 0 finding\(s\), in \d+\.\ds\n$/);
});

test('the command line says so when semgrep is killed before it writes a result', (t) => {
  const done = semgrepCli(t, ['--report'], 'kill -9 $$');
  assert.equal(done.status, 2);
  assert.match(done.stderr, /no result: semgrep exited with 2/);
});

test('the command line says what went wrong and answers 2 for an option it does not know', (t) => {
  const done = semgrepCli(t, ['--nope'], 'exit 0');
  assert.equal(done.status, 2);
  assert.match(done.stderr, /^semgrep: Unknown option --nope\n/);
});
