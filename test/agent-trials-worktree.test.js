// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worktree of one trial (src/main/agents/trials/worktree.ts), on real git.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const { ownHome, repository, git, write, src } = require('./helpers/agent-trials-world');

const { commitAt, addWorktree, changesOf, removeWorktree } = src('agents/trials/worktree.ts');

async function made() {
  const home = ownHome();
  const folder = await repository(path.join(home, 'tidewater-api'));
  const commit = await git(['rev-parse', 'HEAD'], folder);
  const dir = path.join(home, 'tree');
  return { home, folder, commit, dir };
}

test('a commit is named by its full id, and what names none is said in words', async () => {
  const { folder, commit } = await made();
  assert.equal(await commitAt(git, folder, 'main'), commit);
  await assert.rejects(commitAt(git, folder, 'gone'), /no commit “gone”\. Fetch it first/);
  await assert.rejects(commitAt(git, folder, '--all'), /no commit/);
});

test('the hooks of the repository are not run to make a worktree or to read its changes', async () => {
  const { home, folder, commit, dir } = await made();
  const proof = path.join(home, 'hooked');
  for (const hook of ['post-checkout', 'pre-commit']) fs.writeFileSync(path.join(folder, '.git/hooks', hook), `#!/bin/sh\ntouch '${proof}'\n`, { mode: 0o755 });
  await addWorktree(git, folder, commit, dir);
  write(dir, { 'new.js': 'x\n' });
  await changesOf(git, dir, commit);
  assert.equal(fs.existsSync(proof), false);
});

test('the changes hold new and changed files, and never one that may hold secrets', async () => {
  const { folder, commit, dir } = await made();
  await addWorktree(git, folder, commit, dir);
  assert.equal(await changesOf(git, dir, commit), '');
  write(dir, { '.env': 'PASSWORD=hunter2\n' });
  assert.equal(await changesOf(git, dir, commit), '');
  write(dir, { 'src/new file \u00e9.js': 'export const added = 1;\n', 'src/cart.js': 'export const total = 3;\n' });
  const diff = await changesOf(git, dir, commit);
  assert.match(diff, /\+export const added = 1;/);
  assert.match(diff, /new file é\.js/);
  assert.match(diff, /\+export const total = 3;/);
  assert.doesNotMatch(diff, /hunter2/);
});

test('a very long diff is cut', async () => {
  const { folder, commit, dir } = await made();
  await addWorktree(git, folder, commit, dir);
  write(dir, { 'big.txt': 'line of text\n'.repeat(30_000) });
  assert.equal((await changesOf(git, dir, commit)).length, 200_000);
});

test('a worktree goes, also when git cannot remove it', async () => {
  const { folder, commit, dir } = await made();
  await addWorktree(git, folder, commit, dir);
  await removeWorktree(git, folder, dir);
  assert.equal(fs.existsSync(dir), false);
  await addWorktree(git, folder, commit, dir);
  fs.rmSync(path.join(dir, '.git'));
  await removeWorktree(git, folder, dir);
  assert.equal(fs.existsSync(dir), false);
  assert.equal((await git(['worktree', 'list'], folder)).split('\n').length, 1);
});

test('removing never fails, also when the repository cannot even be pruned', async () => {
  const { home, dir } = await made();
  write(dir, { 'a.txt': 'x' });
  await removeWorktree(git, path.join(home, 'no-repository'), dir);
  assert.equal(fs.existsSync(dir), false);
});
