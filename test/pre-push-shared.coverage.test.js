// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// scripts/pre-push-shared.mjs (the pre-push hook's check of the phone app) and
// scripts/install-hooks.mjs (npm install's setting of core.hooksPath), against
// repositories made on the spot. The phone app is a stub: nothing is installed.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { execFileSync, spawnSync } = require('node:child_process');
const { main } = require('../scripts/pre-push-shared.mjs');

const GIT = '/usr/bin/git';
const SCRIPTS = path.join(__dirname, '..', 'scripts');
const ZERO = '0'.repeat(40);

const git = (cwd, ...args) => execFileSync(GIT, ['-C', cwd, '-c', 'user.name=t', '-c', 'user.email=t@example.test', '-c', 'commit.gpgsign=false', ...args], { encoding: 'utf8' }).trim();

/** A repository with a commit of plain files and a commit that changes shared/ (or not, with `touch: false`). */
function makeRepo(dir, { touch = true } = {}) {
  git(dir, 'init', '-q');
  fs.writeFileSync(path.join(dir, 'README.md'), 'one\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'one');
  const first = git(dir, 'rev-parse', 'HEAD');
  fs.mkdirSync(path.join(dir, touch ? 'shared' : 'docs'), { recursive: true });
  fs.writeFileSync(path.join(dir, touch ? 'shared' : 'docs', 'x.ts'), 'two\n');
  git(dir, 'add', '.');
  git(dir, 'commit', '-q', '-m', 'two');
  return { first, second: git(dir, 'rev-parse', 'HEAD') };
}

function withTemp(fn) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'pre-push-cov-'));
  try {
    return fn(dir);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

/**
 * The hook run on `input`, with a phone app folder that has its packages or not.
 * A stub of npm (a script first on the PATH) writes down what it is asked and exits with the status `status` gives for the script.
 */
function hook(input, root, { mobile = null, status = () => 0 } = {}) {
  const said = [];
  const bin = fs.mkdtempSync(path.join(os.tmpdir(), 'npm-stub-'));
  const savedPath = process.env.PATH;
  const log = path.join(bin, 'calls.log');
  const picks = ['typecheck', 'test'].map((script) => `[ "$2" = ${script} ] && exit ${status(script)}`).join('\n');
  fs.writeFileSync(path.join(bin, 'npm'), `#!/bin/sh\necho "$2 $(pwd)" >> '${log}'\n${picks}\nexit 0\n`, { mode: 0o700 });
  process.env.PATH = `${bin}${path.delimiter}${savedPath}`;
  try {
    const code = main({
      input,
      root,
      mobile: mobile ?? path.join(root, 'no-phone-app'),
      log: (line) => said.push(line),
      error: (line) => said.push(`ERR ${line}`),
    });
    const ran = fs.existsSync(log) ? fs.readFileSync(log, 'utf8').trim().split('\n').filter(Boolean).map((line) => line.split(' ')) : [];
    return { code, said, ran };
  } finally {
    process.env.PATH = savedPath;
    fs.rmSync(bin, { recursive: true, force: true });
  }
}

const ref = (local, remote) => `refs/heads/b ${local} refs/heads/b ${remote}\n`;

test('a push that changes nothing of shared/, or deletes a branch, or has no refs, needs no check', () => withTemp((dir) => {
  const { first, second } = makeRepo(dir, { touch: false });
  assert.deepEqual(hook(ref(second, first), dir), { code: 0, said: [], ran: [] });
  assert.deepEqual(hook(ref(ZERO, second), dir), { code: 0, said: [], ran: [] });
  assert.deepEqual(hook('', dir), { code: 0, said: [], ran: [] });
}));

test('a push that changes shared/ is not checked when the phone app is not beside this repository', () => withTemp((dir) => {
  const { first, second } = makeRepo(dir);
  const result = hook(ref(second, first), dir);
  assert.equal(result.code, 0);
  assert.match(result.said[0], /^pre-push: shared\/ changes; the phone app is not beside this repository/);
  assert.deepEqual(result.ran, []);
}));

test('the files it changes are found against the remote, against origin/main for a new branch, or from the whole tree', () => withTemp((dir) => {
  const { first, second } = makeRepo(dir);
  // The remote's commit is not in this repository: the diff against origin/main is next, which is not there either.
  assert.match(hook(ref(second, 'f'.repeat(40)), dir).said[0], /shared\/ changes/);
  // A new branch with no origin/main: every file of the tree counts.
  assert.match(hook(ref(second, ZERO), dir).said[0], /shared\/ changes/);
  // A new branch with an origin/main behind the shared/ commit, and one that is already there.
  git(dir, 'update-ref', 'refs/remotes/origin/main', first);
  assert.match(hook(ref(second, ZERO), dir).said[0], /shared\/ changes/);
  git(dir, 'update-ref', 'refs/remotes/origin/main', second);
  assert.deepEqual(hook(ref(second, ZERO), dir).said, []);
}));

test('with the phone app beside it, its typecheck and its tests run, and the push goes on when they pass', () => withTemp((dir) => {
  const { first, second } = makeRepo(dir);
  const mobile = path.join(dir, 'phone');
  fs.mkdirSync(path.join(mobile, 'node_modules'), { recursive: true });
  const result = hook(ref(second, first), dir, { mobile });
  assert.equal(result.code, 0);
  assert.deepEqual(result.ran, [['typecheck', fs.realpathSync(mobile)], ['test', fs.realpathSync(mobile)]]);
  assert.equal(result.said[0], 'pre-push: shared/ changes: the phone app\'s typecheck and tests, against them');
  assert.match(result.said.at(-1), /the phone app is fine with them; once pushed, run npm run shared:pin/);
}));

test('the push stops at the first of the phone app\'s checks that fails', () => withTemp((dir) => {
  const { first, second } = makeRepo(dir);
  const mobile = path.join(dir, 'phone');
  fs.mkdirSync(path.join(mobile, 'node_modules'), { recursive: true });
  const typecheck = hook(ref(second, first), dir, { mobile, status: (script) => (script === 'typecheck' ? 2 : 0) });
  assert.equal(typecheck.code, 1);
  assert.deepEqual(typecheck.ran.map((r) => r[0]), ['typecheck']);
  assert.match(typecheck.said.at(-1), /^ERR pre-push: the phone app's typecheck fails with these shared modules/);
  const tests = hook(ref(second, first), dir, { mobile, status: (script) => (script === 'test' ? 1 : 0) });
  assert.equal(tests.code, 1);
  assert.deepEqual(tests.ran.map((r) => r[0]), ['typecheck', 'test']);
  assert.match(tests.said.at(-1), /the phone app's test fails/);
}));

test('run as a command it reads the refs from its input and exits 0 for a push that needs no check', () => {
  const result = spawnSync(process.execPath, [path.join(SCRIPTS, 'pre-push-shared.mjs')], { input: `refs/heads/b ${ZERO} refs/heads/b ${ZERO}\n`, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr);
  assert.equal(result.stdout, '');
});

test('install-hooks points core.hooksPath of a clone at .githooks, and ignores a folder that is not one', () => withTemp((dir) => {
  const clone = path.join(dir, 'clone');
  const plain = path.join(dir, 'plain');
  fs.mkdirSync(clone);
  fs.mkdirSync(plain);
  git(clone, 'init', '-q');
  const script = path.join(SCRIPTS, 'install-hooks.mjs');
  const env = { ...process.env, GIT_CEILING_DIRECTORIES: dir };
  assert.equal(spawnSync(process.execPath, [script], { cwd: clone, env }).status, 0);
  assert.equal(git(clone, 'config', 'core.hooksPath'), '.githooks');
  const outside = spawnSync(process.execPath, [script], { cwd: plain, env });
  assert.equal(outside.status, 0);
  assert.equal(fs.existsSync(path.join(plain, '.git')), false);
}));
