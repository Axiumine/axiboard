// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a check reads: the branch heads of real repositories, here and on a remote that is a folder, and the command.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { pathToFileURL } = require('url');

const { run } = require(srcPaths.file('git-exec'));
const { readSignals, unseenCommits } = require(srcPaths.file('schedules/signals'));
const { runCommand, outputOf } = require(srcPaths.file('schedules/command'));
const { freshHeads } = require(srcPaths.file('schedules/condition'));

const COMMITS = { commits: true, checks: false, pulls: false, command: null };
const onlyCommand = (command) => ({ commits: false, checks: false, pulls: false, command });

const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-signals-')));
test.after(() => fs.rmSync(root, { recursive: true, force: true }));

// Only this folder's configuration: the computer's own git settings and profile are not read.
const ENV = { ...process.env, HOME: root, SHELL: '/bin/sh' };
Object.assign(process.env, { GIT_CONFIG_GLOBAL: path.join(root, 'gitconfig'), GIT_CONFIG_SYSTEM: path.join(root, 'none') });
fs.writeFileSync(path.join(root, 'gitconfig'), '[user]\n name = T\n email = t@example.invalid\n[commit]\n gpgsign = false\n[init]\n defaultBranch = main\n');

const git = (dir, ...args) => run(args, dir);
let made = 0;
async function repo() {
  made += 1;
  const dir = path.join(root, `repo-${made}`);
  fs.mkdirSync(dir);
  await git(dir, 'init', '-q');
  await git(dir, 'commit', '-q', '--allow-empty', '-m', 'first');
  return dir;
}
const commit = (dir, subject) => git(dir, 'commit', '-q', '--allow-empty', '-m', subject);
const at = (dir) => ({ cwd: dir, folders: [dir] });

/** Whether the repository holds news since `saved`, as the watch asks it. */
async function news(dir, saved) {
  const { state } = await readSignals(COMMITS, at(dir), ENV);
  const { fresh, known } = freshHeads(saved[dir], state[dir]);
  return fresh.length ? unseenCommits(dir, fresh, known) : false;
}

test('the heads of the branches are read, and an empty set where there is no remote', async () => {
  const dir = await repo();
  const { state, failures } = await readSignals(COMMITS, at(dir), ENV);
  assert.deepEqual(state, { [dir]: { local: [await git(dir, 'rev-parse', 'HEAD')], remote: [] } });
  assert.deepEqual(failures, []);
});

test('only a commit no saved head reaches is new: not a branch on an old one, a reset or a tag', async () => {
  const dir = await repo();
  const first = await git(dir, 'rev-parse', 'HEAD');
  await git(dir, 'tag', '-a', 'v1', '-m', 'v1');
  await commit(dir, 'second');
  const { state } = await readSignals(COMMITS, at(dir), ENV);
  await git(dir, 'branch', 'old', first);
  await git(dir, 'branch', 'from-tag', 'v1');
  assert.equal(await news(dir, state), false);
  await git(dir, 'reset', '-q', '--hard', first);
  assert.equal(await news(dir, state), false);
  await git(dir, 'commit', '-q', '--amend', '--allow-empty', '-m', 'amended');
  assert.equal(await news(dir, state), true);
});

test('a head of the remote that was never fetched is new, one already seen there is not', async () => {
  const origin = await repo();
  const dir = path.join(root, 'clone');
  await git(root, 'clone', '-q', pathToFileURL(origin).href, dir);
  const before = (await readSignals(COMMITS, at(dir), ENV)).state;
  assert.equal(before[dir].remote.length, 1);
  await commit(origin, 'on the remote');
  assert.equal(await news(dir, before), true);
  const seen = (await readSignals(COMMITS, at(dir), ENV)).state;
  await git(dir, 'pull', '-q');
  assert.equal(await news(dir, seen), false, 'what was pulled had been seen on the remote');
});

test('the remote is origin, else the first; one that does not answer leaves only its side unread', async () => {
  const origin = await repo();
  const dir = await repo();
  await git(dir, 'remote', 'add', 'upstream', pathToFileURL(origin).href);
  assert.deepEqual((await readSignals(COMMITS, at(dir), ENV)).state[dir].remote, [await git(origin, 'rev-parse', 'HEAD')]);
  await git(dir, 'remote', 'add', 'origin', pathToFileURL(path.join(root, 'gone')).href);
  const { state, failures } = await readSignals(COMMITS, at(dir), ENV);
  assert.deepEqual(Object.keys(state[dir]), ['local']);
  assert.deepEqual(failures, ['the remote did not answer']);
});

test('what git cannot compare has no answer', async () => {
  assert.equal(await unseenCommits(path.join(root, 'nowhere'), ['a'.repeat(40)], []), null);
});

test('branches that cannot be listed leave the local side unread, and the remote one is read', async (t) => {
  const dir = await repo();
  const real = cp.execFile;
  t.mock.method(cp, 'execFile', (file, args, options, done) => (args[0] === 'for-each-ref' ? done(Object.assign(new Error('broken'), { code: 128 }), '', 'fatal: broken') : real(file, args, options, done)));
  const { state, failures } = await readSignals(COMMITS, at(dir), ENV);
  assert.deepEqual(state, { [dir]: { remote: [] } });
  assert.deepEqual(failures, ['Git could not read the repository']);
});

test('each repository is read once, whatever folders and worktrees name it; a folder in none is left out', async () => {
  const dir = await repo();
  const tree = path.join(root, 'tree');
  await git(dir, 'worktree', 'add', '-q', '-b', 'side', tree);
  const sub = path.join(dir, 'sub');
  fs.mkdirSync(sub);
  const plain = fs.mkdtempSync(path.join(root, 'plain-'));
  const other = await repo();
  const { state } = await readSignals(COMMITS, { cwd: sub, folders: [sub, tree, plain, path.join(root, 'missing'), other] }, ENV);
  assert.deepEqual(Object.keys(state), [dir, other]);
  assert.deepEqual(await readSignals(COMMITS, at(plain), ENV), { state: {}, failures: ['no Git repository to check'] });
});

test('the command gives the hash of its standard output alone, with or without a repository', async () => {
  const hash = crypto.createHash('sha256').update('one\n').digest('hex');
  const dir = fs.mkdtempSync(path.join(root, 'cmd-'));
  fs.writeFileSync(path.join(dir, 'value'), 'one\n');
  assert.deepEqual(await readSignals(onlyCommand('cat value; echo noise >&2'), at(dir), ENV), { state: { '': { command: hash } }, failures: [] });
  assert.deepEqual(await readSignals(onlyCommand('exit 10'), at(dir), ENV), { state: {}, failures: ['the command failed (exit code 10)'] });
  const both = await readSignals({ ...COMMITS, command: 'echo one' }, at(dir), ENV);
  assert.deepEqual(both, { state: { '': { command: hash } }, failures: ['no Git repository to check'] });
});

test('a command that goes on printing past its limit is ended once', { skip: process.platform === 'win32' }, async () => {
  const printed = path.join(root, 'printed-twice');
  const command = `trap '' TERM; echo a; sleep 0.3; echo b; sleep 0.3; touch '${printed}'`;
  assert.deepEqual(await runCommand(command, root, ENV, { maxBytes: 1 }), { failed: 'the command printed too much' });
  for (const end = performance.now() + 60_000; !fs.existsSync(printed) && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
  assert.equal(fs.existsSync(printed), true);
});

test('a command that hangs, prints too much or cannot start has no answer', async () => {
  assert.deepEqual(await runCommand('sleep 30 & echo a; wait', root, ENV, { timeoutMs: 200 }), { failed: 'the command took too long' });
  assert.deepEqual(await runCommand('yes', root, ENV, { maxBytes: 1000 }), { failed: 'the command printed too much' });
  assert.deepEqual(await runCommand('true', path.join(root, 'missing'), ENV), { failed: 'the command could not start' });
  assert.deepEqual(await runCommand('true', root, { ...ENV, SHELL: undefined }), { hash: crypto.createHash('sha256').digest('hex') });
});

test('a command that a signal ends has no exit code to tell', { skip: process.platform === 'win32' }, async () => {
  assert.deepEqual(await runCommand('kill -9 $$', root, ENV), { failed: 'the command failed' });
});

test('what a command leaves in the background is not waited for', async () => {
  const result = await runCommand('sleep 3 & echo a', root, ENV);
  assert.equal(result.hash, crypto.createHash('sha256').update('a\n').digest('hex'));
});

test('on Windows the command goes to the command interpreter', { skip: process.platform === 'win32' }, async (t) => {
  const interpreter = path.join(root, 'interpreter');
  fs.writeFileSync(interpreter, '#!/bin/sh\necho "$@"\n', { mode: 0o755 });
  const { platform } = process;
  Object.defineProperty(process, 'platform', { value: 'win32' });
  t.after(() => Object.defineProperty(process, 'platform', { value: platform }));
  const printed = crypto.createHash('sha256').update('/d /s /c dir\n').digest('hex');
  assert.deepEqual(await runCommand('dir', root, { ...ENV, ComSpec: interpreter }), { hash: printed });
  assert.deepEqual(await runCommand('dir', root, { ...ENV, ComSpec: undefined }), { failed: 'the command could not start' });
});

test('ls-remote gets no way to ask for a password, and a limit', async (t) => {
  const dir = await repo();
  await git(dir, 'remote', 'add', 'origin', pathToFileURL(dir).href);
  const calls = [];
  const real = cp.spawn;
  t.mock.method(cp, 'spawn', (file, args, options) => {
    calls.push({ args, env: options.env });
    return real(file, args, options);
  });
  await readSignals(COMMITS, at(dir), ENV);
  const { env } = calls.find((call) => call.args[0] === 'ls-remote');
  assert.deepEqual([env.GCM_INTERACTIVE, env.GIT_ASKPASS, env.SSH_ASKPASS, env.SSH_ASKPASS_REQUIRE, env.GIT_TERMINAL_PROMPT], ['never', '', '', 'never', '0']);
});

const alive = (pid) => {
  try {
    process.kill(pid, 0);
    return true;
  } catch {
    return false;
  }
};
/** Waits for the process whose id is in `file` to be gone. */
async function gone(file) {
  const pid = Number(fs.readFileSync(file, 'utf8'));
  assert.ok(pid > 1);
  for (const end = performance.now() + 60_000; alive(pid) && performance.now() < end;) await new Promise((resolve) => setTimeout(resolve, 20));
  return !alive(pid);
}
const skipWindows = { skip: process.platform === 'win32' };

test('what is left in the background holding the output is ended with the check', skipWindows, async () => {
  const file = path.join(root, 'left.pid');
  const result = await runCommand(`sleep 41 & echo $! > '${file}'; echo a`, root, ENV);
  assert.equal(result.hash, crypto.createHash('sha256').update('a\n').digest('hex'));
  assert.equal(await gone(file), true);
});

test('a remote that does not answer in time takes the program git started for it along', skipWindows, async () => {
  const file = path.join(root, 'ssh.pid');
  const env = { ...ENV, GIT_SSH_COMMAND: `echo $$ > '${file}'; exec sleep 53 #` };
  const program = { file: 'git', args: ['ls-remote', '--heads', 'ssh://nobody@example.invalid/x.git'], cwd: root, env };
  assert.equal(await outputOf(program, { timeoutMs: 1000 }), null);
  assert.equal(await gone(file), true);
});
