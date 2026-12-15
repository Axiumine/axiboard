// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.ts: what test/git-actions.test.js leaves: a name git itself refuses, a push to the remote the
// configuration names, a git that cannot be started, and an identity that is cleared twice.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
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
  mock.method(cp, 'spawn', () => { throw new Error('spawn git ENOENT'); });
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
