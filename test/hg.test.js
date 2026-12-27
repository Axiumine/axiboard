// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const hgModule = require(srcPaths.file('hg'));
const { isHgRepo, status, snapshot } = hgModule;

test('the facade has a twin of every call on git.ts', () => {
  assert.deepEqual(Object.keys(hgModule).sort(), ['discardFiles', 'fileDiff', 'ignorePaths', 'isHgRepo', 'readEditableFile', 'readStagedChanges', 'saveEditedFile', 'sideDiff', 'snapshot', 'stageFiles', 'stageLines', 'status']);
  for (const name of Object.keys(hgModule)) assert.equal(typeof hgModule[name], 'function', name);
});

test('a folder is a repository after hg init, and only one that exists', { skip: fx.skip }, async (t) => {
  const dir = fx.tempDir(t);
  assert.equal(await isHgRepo(dir), false);
  assert.deepEqual(await snapshot(dir), { git: false });
  await assert.rejects(status(dir), /not in a Mercurial repository/);
  fx.hg(dir, ['init']);
  assert.equal(await isHgRepo(dir), true);
  assert.equal(await isHgRepo(path.join(dir, 'missing')), false);
});

test('a repository before its first commit', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, {});
  assert.deepEqual(await snapshot(repo), {
    git: true,
    branch: 'default',
    detached: false,
    head: '',
    dirty: false,
    ahead: null,
    behind: null,
    operation: null,
    changes: [],
    stats: { insertions: 0, deletions: 0 },
    commits: [],
  });
});

test('status names the bookmark, else the branch, and the changed paths when asked', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  assert.deepEqual(await status(repo), { branch: 'default', dirty: false, ahead: null, behind: null });
  fx.hg(repo, ['branch', '-q', 'stable']);
  assert.equal((await status(repo)).branch, 'stable');
  fx.hg(repo, ['bookmark', 'topic']);
  fx.write(repo, { 'new.txt': 'n\n' });
  assert.deepEqual(await status(repo, { withPaths: true }), {
    branch: 'topic',
    dirty: true,
    ahead: null,
    behind: null,
    changed: ['new.txt'],
  });
});

test('the snapshot has the commits, the changes and the lines they add and remove', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { 'f.txt': 'one\ntwo\nthree\n', 'gone.txt': 'a\nb', bin: 'a\0b\nc\n', 'sub/g': 'x\n' });
  fx.commit(repo, 'second commit\n\nwith a body', { 'sub/g': 'x\ny\n' });
  fx.write(repo, { 'f.txt': 'one\n2\nthree\n', 'untracked.txt': 'u\nv\n' });
  fs.rmSync(path.join(repo, 'gone.txt'));
  fs.rmSync(path.join(repo, 'bin'));
  const shot = await snapshot(path.join(repo, 'sub'), { commitLimit: 0 });
  assert.equal(shot.git, true);
  assert.match(shot.head, /^[0-9a-f]{12}$/);
  assert.equal(shot.dirty, true);
  assert.equal(shot.operation, null);
  assert.deepEqual(
    shot.changes.map((c) => c.path),
    ['f.txt', 'bin', 'gone.txt', 'untracked.txt'],
  );
  assert.deepEqual(shot.stats, { insertions: 3, deletions: 3 });
  assert.equal(shot.commits.length, 2);
  const [last] = shot.commits;
  assert.equal(last.subject, 'second commit');
  assert.equal(last.author, 'Test');
  assert.ok(last.hash.startsWith(last.shortHash));
  assert.match(last.date, /^\d{4}-\d\d-\d\dT\d\d:\d\d:\d\d[+-]\d\d:\d\d$/);
  assert.equal((await snapshot(repo, { commitLimit: 1 })).commits.length, 1);
});

test('the snapshot says what operation is under way', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  const operation = async () => (await snapshot(repo)).operation;
  const mark = (name) => fs.writeFileSync(path.join(repo, '.hg', name), '');
  const unmark = (name) => fs.rmSync(path.join(repo, '.hg', name));
  for (const [file, expected] of [
    ['bisect.state', 'bisect'],
    ['graftstate', 'cherry-pick'],
    ['shelvedstate', 'rebase'],
    ['histedit-state', 'rebase'],
    ['rebasestate', 'rebase'],
  ]) {
    mark(file);
    assert.equal(await operation(), expected);
    unmark(file);
  }
  assert.equal((await snapshot(fx.mergingRepo(t))).operation, 'merge');
});

test('a conflict left by an update is a merge to finish', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { f: '1\n' });
  fx.commit(repo, 'two', { f: '2\n' });
  fx.hg(repo, ['update', '-q', '-r', '0']);
  fx.write(repo, { f: 'mine\n' });
  fx.hg(repo, ['update', '-r', '1'], [1]);
  const shot = await snapshot(repo);
  assert.equal(shot.operation, 'merge');
  assert.equal(shot.changes[0].status, 'conflicted');
});
