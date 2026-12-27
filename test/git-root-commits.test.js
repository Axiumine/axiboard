// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git.ts rootCommitHashes: the identity of a repository. A repository with no commit has no root commit, and that is told
// from a git that failed or did not answer, which rejects.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));
const exec = require(srcPaths.file('git-exec'));

// The git the repositories are made with: one at a fixed place, not looked up on the PATH.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const dirs = [];
afterEach(() => {
  mock.restoreAll();
  mock.timers.reset();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-git-roots-')));
  dirs.push(dir);
  return dir;
}
const gitIn = (dir, ...args) => cp.spawnSync(GIT, args, { cwd: dir, encoding: 'utf8' }).stdout.trim();

test('a repository with no commit has no root commit, and a git that fails is not that', { skip }, async () => {
  const empty = tmp();
  gitIn(empty, 'init', '-q', '-b', 'main');
  assert.deepEqual(await git.rootCommitHashes(empty), []);
  await assert.rejects(git.rootCommitHashes(tmp()), (error) => error.code === 128);
});

test('a git that does not answer in time is not a repository with no root commit', async () => {
  const calls = [];
  mock.method(cp, 'execFile', (file, args) => {
    calls.push(args);
    return { stdin: { end() {} }, kill() {} };
  });
  mock.timers.enable({ apis: ['setTimeout'] });
  const caught = assert.rejects(git.rootCommitHashes('/r'), (error) => error.code === exec.TIMEOUT_CODE);
  mock.timers.tick(60000);
  await caught;
  assert.equal(calls.length, 1);
});

test('the root commits of a repository are its commits with no parent', { skip }, async () => {
  const repo = tmp();
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'one');
  gitIn(repo, '-c', 'user.name=T', '-c', 'user.email=t@example.com', 'commit', '-q', '--allow-empty', '-m', 'two');
  assert.deepEqual(await git.rootCommitHashes(repo), [gitIn(repo, 'rev-list', '--max-parents=0', 'HEAD')]);
});
