// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const srcPaths = require('../testing/paths');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';

const commits = (dir) => w.hg(dir, 'log', '--template={desc}\n').split('\n');
const backups = (dir) => (w.exists(dir, '.hg/strip-backup') ? fs.readdirSync(path.join(dir, '.hg/strip-backup')).length : 0);
const chosen = (dir) => [...require(srcPaths.file('hg-status')).hgChosen(dir)].sort();

/** a - b - c on the bookmark `main`, checked out. */
function line() {
  const dir = w.repo();
  const a = w.node(dir);
  w.hg(dir, 'bookmark', 'main');
  const b = w.commit(dir, 'b');
  const c = w.commit(dir, 'c');
  return { dir, a, b, c };
}

test('resetToCommit hard strips the current line and keeps a backup', { skip }, async () => {
  const { dir, a } = line();
  w.write(dir, 'a', 'changed');
  await w.ok(dir, 'resetToCommit', { commit: a, mode: 'hard' });
  assert.deepEqual(commits(dir), ['a']);
  assert.equal(w.marks(dir).main, a);
  assert.equal(w.active(dir), 'main');
  assert.equal(w.read(dir, 'a'), 'a');
  assert.equal(backups(dir), 1);
});

test('resetToCommit mixed keeps the files, unstaged; soft keeps them chosen', { skip }, async () => {
  const mixed = line();
  w.write(mixed.dir, 'a', 'changed');
  await w.ok(mixed.dir, 'resetToCommit', { commit: mixed.a });
  assert.deepEqual(commits(mixed.dir), ['a']);
  assert.equal(w.read(mixed.dir, 'a'), 'changed');
  assert.equal(w.status(mixed.dir), 'M a\n? b\n? c');
  assert.deepEqual(chosen(mixed.dir), []);
  assert.equal(w.active(mixed.dir), 'main');

  const soft = line();
  w.write(soft.dir, 'a', 'changed');
  w.hg(soft.dir, 'remove', 'b');
  w.write(soft.dir, 'new', 'new');
  w.hg(soft.dir, 'add', 'new');
  await w.ok(soft.dir, 'resetToCommit', { commit: soft.b, mode: 'soft' });
  assert.equal(w.status(soft.dir), 'M a\nA c\nA new\nR b');
  assert.deepEqual(chosen(soft.dir), ['c']);
  assert.equal(w.marks(soft.dir).main, soft.b);
});

test('reset leaves what another branch, bookmark or tag holds', { skip }, async () => {
  for (const hold of [
    ['bookmark', '--inactive', 'keep'],
    ['tag', '--local', 'keep'],
  ]) {
    const { dir, a, c } = line();
    w.hg(dir, ...hold);
    await w.ok(dir, 'resetToCommit', { commit: a, mode: 'hard' });
    assert.equal(w.node(dir), a);
    assert.equal(w.marks(dir).main, a);
    assert.equal(w.node(dir, c), c, hold[0]);
    assert.equal(backups(dir), 0);
  }
  const { dir, a, b, c } = line();
  w.hg(dir, 'update', '--quiet', b);
  const side = w.commit(dir, 'side');
  w.hg(dir, 'update', '--quiet', 'main');
  await w.ok(dir, 'resetToCommit', { commit: a, mode: 'mixed' });
  assert.equal(w.node(dir, side), side);
  assert.equal(w.node(dir, b), b);
  assert.throws(() => w.node(dir, c), "only c was the current line's alone");
});

test('reset without a bookmark, and in the middle of a merge', { skip }, async () => {
  const dir = w.repo();
  const a = w.node(dir);
  const b = w.commit(dir, 'b');
  await w.fails(dir, 'resetToCommit', { commit: a, mode: 'keep' }, /^Invalid reset mode 'keep'$/);
  w.hg(dir, 'update', '--quiet', a);
  w.commit(dir, 'side');
  w.hg(dir, 'merge', b);
  await w.fails(dir, 'resetToCommit', { commit: a, mode: 'soft' }, /cannot keep the files of an uncommitted merge/);
  await w.ok(dir, 'resetToCommit', { commit: a, mode: 'hard' });
  assert.equal(w.node(dir), a);
  assert.equal(w.node(dir, b), b, 'the merged head is another branch');
});

test('dropCommit of the checked-out commit refuses uncommitted changes', { skip }, async () => {
  const { dir, a, b, c } = line();
  w.write(dir, 'a', 'changed');
  await w.fails(dir, 'dropCommit', { commit: c }, /^Nothing was dropped: there are uncommitted changes/);
  assert.equal(w.read(dir, 'a'), 'changed');
  w.write(dir, 'a', 'a');
  const dropped = await w.ok(dir, 'dropCommit', { commit: c });
  assert.deepEqual([dropped.mode, dropped.resetTo], ['tip', b]);
  assert.equal(w.marks(dir).main, b);
  assert.equal(backups(dir), 1);
  w.hg(dir, 'update', '--quiet', a);
  await w.fails(dir, 'dropCommit', { commit: a }, /^A root commit or a merge commit cannot be dropped this way$/);
});

test('dropCommit inside the current line rebases what is on top, and strips', { skip }, async () => {
  const { dir, b } = line();
  const dropped = await w.ok(dir, 'dropCommit', { commit: b });
  assert.equal(dropped.mode, 'rebase');
  assert.deepEqual(commits(dir), ['c', 'a']);
  assert.equal(w.exists(dir, 'b'), false);
  assert.equal(w.active(dir), 'main');
});

// Three tests, each with its own time limit: every hg call starts Python, and together they passed it on a busy computer.
test('dropCommit refuses a root commit and one other branches are built on', { skip }, async () => {
  const forked = line();
  await w.fails(forked.dir, 'dropCommit', { commit: forked.a }, /^A root commit cannot be dropped this way$/);
  const d = w.commit(forked.dir, 'd');
  w.hg(forked.dir, 'update', '--quiet', forked.c);
  await w.fails(forked.dir, 'dropCommit', { commit: forked.b }, /other branches are built on it/);
  // The checked-out commit with work on top of it elsewhere: it leaves the current line, and stays for that work.
  await w.ok(forked.dir, 'dropCommit', { commit: forked.c });
  assert.equal(w.node(forked.dir), forked.b);
  assert.equal(w.node(forked.dir, d), d);
});

test('dropCommit refuses a commit with a second child, and one off the current branch', { skip }, async () => {
  const two = line();
  w.hg(two.dir, 'update', '--quiet', two.b);
  w.commit(two.dir, 'other');
  w.hg(two.dir, 'update', '--quiet', two.c);
  await w.fails(two.dir, 'dropCommit', { commit: two.b }, /exactly one non-merge child/);

  const away = line();
  w.hg(away.dir, 'update', '--quiet', away.a);
  w.commit(away.dir, 'elsewhere');
  await w.fails(away.dir, 'dropCommit', { commit: away.b }, /^This commit is not on the current branch$/);
});

test('dropCommit refuses a commit a bookmark or a tag holds', { skip }, async () => {
  for (const [hold, rev] of [
    [['bookmark', '--inactive', 'keep'], 'b'],
    [['tag', '--local', 'keep'], 'c'],
  ]) {
    const held = line();
    w.hg(held.dir, ...hold, `--rev=${held[rev]}`);
    await w.fails(held.dir, 'dropCommit', { commit: held.b }, /'keep' points at it or above it/);
    assert.equal(commits(held.dir).length, 3);
  }
});

test('resetUncommitted: mixed unchooses, hard discards', { skip }, async () => {
  const { dir, a } = line();
  const { hgChoose } = require(srcPaths.file('hg-status'));
  w.write(dir, 'a', 'changed');
  hgChoose(dir, ['a'], true);
  await w.ok(dir, 'resetUncommitted', {});
  assert.deepEqual(chosen(dir), []);
  assert.equal(w.read(dir, 'a'), 'changed');
  await w.fails(dir, 'resetUncommitted', { mode: 'soft' }, /^Invalid reset mode 'soft'$/);
  await w.ok(dir, 'resetUncommitted', { mode: 'hard' });
  assert.equal(w.read(dir, 'a'), 'a');
  assert.equal(w.active(dir), 'main');
  w.hg(dir, 'update', '--quiet', a);
  w.write(dir, 'a', 'changed');
  await w.ok(dir, 'resetUncommitted', { mode: 'hard' });
  assert.equal(w.read(dir, 'a'), 'a');
  assert.equal(w.node(dir), a);
});

test('cleanUntracked keeps ignored files, other repositories and, unless asked, new folders', { skip }, async () => {
  const dir = w.repo();
  w.commit(dir, 'src/kept');
  w.commit(dir, '.hgignore', 'ignored\n');
  for (const file of ['loose', 'src/loose', 'new/deep/file', 'ignored', '.git/HEAD', 'nested/.git/config', 'nested/file']) w.write(dir, file, 'x');
  await w.ok(dir, 'cleanUntracked', {});
  assert.equal(w.exists(dir, 'loose'), false);
  assert.equal(w.exists(dir, 'src/loose'), false);
  for (const file of ['new/deep/file', 'ignored', '.git/HEAD', 'nested/file', 'src/kept']) assert.ok(w.exists(dir, file), file);
  // A folder that keeps other files stays.
  w.write(dir, 'src/loose', 'x');
  await w.ok(dir, 'cleanUntracked', { removeDirectories: true });
  assert.equal(w.exists(dir, 'new'), false);
  for (const file of ['ignored', '.git/HEAD', 'nested/file', 'nested/.git/config', 'src/kept']) assert.ok(w.exists(dir, file), file);
  await w.ok(dir, 'cleanUntracked', { removeDirectories: true });

  // A repository with nothing tracked: only what is at its root is loose.
  const empty = w.folder('empty');
  w.hg(w.root, 'init', empty);
  w.write(empty, 'f', 'x');
  w.write(empty, 'd/f', 'x');
  await w.ok(empty, 'cleanUntracked', {});
  assert.equal(w.exists(empty, 'f'), false);
  assert.ok(w.exists(empty, 'd/f'));
});
