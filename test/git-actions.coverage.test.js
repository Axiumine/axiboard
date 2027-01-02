// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.ts: what test/git-actions.test.js leaves: a name git itself refuses, a push to the remote the
// configuration names, a git that cannot be started, an identity that is cleared twice, and the answers git gives
// when it fails: its stderr or none, a hook that stops a commit, a diff or a merge-base that cannot run.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const EventEmitter = require('node:events');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));
const actions = require(srcPaths.file('git-actions'));

const dirs = [];
afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const run = (actionId, dir, params, ctx) => actions.ACTIONS[actionId].run(dir, params || {}, ctx || {});

async function makeRepo() {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-cov-')));
  dirs.push(repo);
  await git.run(['init', '-q', '-b', 'main'], repo);
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  await git.run(['add', 'README.md'], repo);
  await git.run(['commit', '-q', '-m', 'init'], repo);
  return repo;
}

test('a new name that git refuses is refused with the name, though the baseline check lets it through', async () => {
  const repo = await makeRepo();
  const head = await git.run(['rev-parse', 'HEAD'], repo);
  await assert.rejects(run('createBranch', repo, { name: 'bad~name', commit: head }), /'bad~name' is not a valid reference name/);
  await assert.rejects(run('addTag', repo, { name: 'bad^tag', commit: head }), /'bad\^tag' is not a valid reference name/);
  assert.equal((await run('createBranch', repo, { name: 'good-name', commit: head })).name, 'good-name');
});

test('a branch is pushed to the remote the configuration names for it', async () => {
  const repo = await makeRepo();
  const bare = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-cov-bare-'));
  dirs.push(bare);
  await git.run(['init', '-q', '--bare', '-b', 'main'], bare);
  await git.run(['remote', 'add', 'upstream', bare], repo);
  await git.run(['config', 'branch.main.pushRemote', 'upstream'], repo);
  assert.deepEqual(await run('pushBranch', repo, { branch: 'main' }), { branch: 'main', pushed: ['upstream'] });
  assert.match(await git.run(['rev-parse', 'refs/heads/main'], bare), /^[0-9a-f]{40}$/);
  await git.run(['config', '--unset', 'branch.main.pushRemote'], repo);
  await git.run(['config', 'remote.pushDefault', 'upstream'], repo);
  assert.deepEqual((await run('pushBranch', repo, { branch: 'main' })).pushed, ['upstream']);
});

test('a git that cannot be started rejects a network action and a commit with the reason', async () => {
  const repo = await makeRepo();
  mock.method(cp, 'spawn', () => {
    throw new Error('spawn git ENOENT');
  });
  await assert.rejects(run('fetchAllRemotes', repo, {}), /spawn git ENOENT/);
  fs.appendFileSync(path.join(repo, 'README.md'), 'more\n');
  await git.run(['add', 'README.md'], repo);
  await assert.rejects(run('commitStaged', repo, { message: 'second' }), /spawn git ENOENT/);
});

test('an identity that is cleared twice is cleared, and names the empty value', async () => {
  const repo = await makeRepo();
  assert.deepEqual(await run('setUserDetails', repo, { email: null }), { email: null });
  assert.deepEqual(await run('setUserDetails', repo, { email: null }), { email: null });
  assert.equal(await git.run(['config', '--local', '--get', 'user.email'], repo).catch(() => 'unset'), 'unset');
  assert.deepEqual(await run('setUserDetails', repo, { name: null, email: 'new@example.com' }), { name: null, email: 'new@example.com' });
});

/** execFile as it is, except that a git whose arguments `match` fails with `error` and `stderr`. */
function failGit(match, error, stderr) {
  const real = cp.execFile;
  mock.method(cp, 'execFile', (file, argv, options, callback) => {
    if (match(argv)) callback(error, '', stderr);
    else real(file, argv, options, callback);
  });
}

async function commitFile(repo, name, text) {
  fs.writeFileSync(path.join(repo, name), text);
  await git.run(['add', name], repo);
  await git.run(['commit', '-q', '-m', `add ${name}`], repo);
  return git.run(['rev-parse', 'HEAD'], repo);
}

test('a git that fails without a word on stderr says what its error says, or else which command it was', async () => {
  const repo = await makeRepo();
  const answers = [new Error('spawn git EACCES'), new Error('')];
  mock.method(cp, 'execFile', (file, argv, options, callback) => {
    callback(answers.shift(), '', '');
  });
  await assert.rejects(run('revert', repo, { commit: 'abc1234' }), { message: 'spawn git EACCES' });
  await assert.rejects(run('revert', repo, { commit: 'abc1234' }), { message: 'git rev-parse failed' });
});

test('a network action whose git ends with a code and no output says which command and which code', async () => {
  const repo = await makeRepo();
  mock.method(cp, 'spawn', () => {
    const child = Object.assign(new EventEmitter(), { stdout: new EventEmitter(), stderr: new EventEmitter() });
    setImmediate(() => child.emit('close', 3));
    return child;
  });
  await assert.rejects(run('fetchAllRemotes', repo, {}), { message: 'git fetch failed with code 3' });
  mock.restoreAll();
  await assert.rejects(run('fetchRemote', repo, { remote: 'nowhere' }), /does not appear to be a git repository/);
});

test('a missing params object is the same as an empty one', async () => {
  const repo = await makeRepo();
  assert.deepEqual(await actions.ACTIONS.fetchAllRemotes.run(repo, null, {}), {});
});

test('a repository with no commit has no current branch, so there is no branch to delete', async () => {
  const repo = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-cov-')));
  dirs.push(repo);
  await git.run(['init', '-q', '-b', 'main'], repo);
  await assert.rejects(run('deleteBranch', repo, { name: 'main' }), /Branch 'main' does not exist/);
  await assert.rejects(run('renameBranch', repo, { oldName: 'main', newName: 'next' }), /Branch 'main' does not exist/);
});

test('a merge-base that fails with a message is an error, not a branch that is not an ancestor', async () => {
  const repo = await makeRepo();
  const first = await commitFile(repo, 'a.txt', 'a\n');
  await commitFile(repo, 'b.txt', 'b\n');
  failGit((argv) => argv[0] === 'merge-base', new Error('x'), 'fatal: Not a valid commit name');
  await assert.rejects(run('dropCommit', repo, { commit: first }), { message: 'fatal: Not a valid commit name' });
});

test('a commit that is dropped while the branch cannot be read is refused as a detached HEAD', async () => {
  const repo = await makeRepo();
  const first = await commitFile(repo, 'a.txt', 'a\n');
  await commitFile(repo, 'b.txt', 'b\n');
  failGit((argv) => argv.includes('--abbrev-ref'), new Error('x'), '');
  await assert.rejects(run('dropCommit', repo, { commit: first }), /Cannot drop this commit while HEAD is detached/);
});

test('a tip commit with no parent cannot be dropped', async () => {
  const repo = await makeRepo();
  const head = await git.run(['rev-parse', 'HEAD'], repo);
  await assert.rejects(run('dropCommit', repo, { commit: head }), /A root commit or a merge commit cannot be dropped this way/);
});

test('a diff of the index that fails with a message is an error, not a sign that something is staged', async () => {
  const repo = await makeRepo();
  failGit((argv) => argv.includes('--cached'), new Error('x'), 'fatal: bad index file');
  await assert.rejects(run('commitStaged', repo, { message: 'second' }), { message: 'fatal: bad index file' });
});

test('a message longer than a commit takes is refused before git runs', async () => {
  const repo = await makeRepo();
  await assert.rejects(run('commitStaged', repo, { message: 'x'.repeat(100_001) }), /The commit message is too long/);
});

test('a hook that stops a commit with its words on stdout, or with none, is the error', { skip: process.platform === 'win32' && 'POSIX hooks' }, async () => {
  const repo = await makeRepo();
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  await git.run(['config', 'core.hooksPath', path.dirname(hook)], repo);
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.appendFileSync(path.join(repo, 'README.md'), 'more\n');
  await git.run(['add', 'README.md'], repo);
  for (const [script, reason] of [
    ['echo "only on stdout"\nexit 1', 'only on stdout'],
    ['exit 1', 'git commit failed with code 1'],
  ]) {
    fs.writeFileSync(hook, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
    await assert.rejects(run('commitStaged', repo, { message: 'second' }), { message: reason });
  }
});

/** A repository whose pre-commit hook is `script`, with a change staged. */
async function withHook(script) {
  const repo = await makeRepo();
  const hook = path.join(repo, '.git', 'hooks', 'pre-commit');
  await git.run(['config', 'core.hooksPath', path.dirname(hook)], repo);
  fs.mkdirSync(path.dirname(hook), { recursive: true });
  fs.writeFileSync(hook, `#!/bin/sh\n${script}\n`, { mode: 0o755 });
  fs.appendFileSync(path.join(repo, 'README.md'), 'more\n');
  await git.run(['add', 'README.md'], repo);
  return repo;
}

const commitError = (repo) =>
  run('commitStaged', repo, { message: 'second' }).then(
    () => assert.fail('the hook stops the commit'),
    (err) => err.message,
  );

const posixHooks = process.platform === 'win32' && 'POSIX hooks';

test('a long output of a hook keeps its first and its last lines, and says how many are left out', { skip: posixHooks }, async () => {
  const repo = await withHook(`i=1\nwhile [ $i -le 4000 ]; do echo "hook line $i"; i=$((i + 1)); done\nexit 1`);
  const lines = (await commitError(repo)).split('\n');
  assert.equal(lines[0], 'hook line 1');
  assert.equal(lines.at(-1), 'hook line 4000');
  const gap = lines.findIndex((line) => line.includes('lines left out'));
  const left = Number(/^… (\d+) lines left out …$/.exec(lines[gap])[1]);
  assert.ok(left > 0);
  // Every other line is whole and in its place, on both sides of the gap.
  assert.equal(lines.length - 1 + left, 4000);
  assert.equal(lines[gap - 1], `hook line ${gap}`);
  assert.equal(lines[gap + 1], `hook line ${gap + left + 1}`);
});

test('one very long line of a hook is cut in its middle, which is said', { skip: posixHooks }, async () => {
  const repo = await withHook(`head -c 40000 /dev/zero | tr '\\0' a >&2\nexit 1`);
  const lines = (await commitError(repo)).split('\n');
  assert.deepEqual(
    lines.map((line) => line.length),
    [4000, lines[1].length, 12_000],
  );
  assert.equal(lines[1], '… part of a long line left out …');
});
