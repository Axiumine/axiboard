// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const srcPaths = require('../testing/paths');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';
const { hgChoose, hgChosen } = require(srcPaths.file('hg-status'));

const committed = (dir) => w.hg(dir, 'status', '--change', '.').split('\n');
const subject = (dir) => w.hg(dir, 'log', '--rev=.', '--template={desc}');

test('commitStaged commits the chosen files only: new, deleted and renamed ones too', { skip }, async () => {
  const dir = w.repo();
  w.commit(dir, 'b');
  w.commit(dir, 'c');
  w.hg(dir, 'bookmark', 'main');
  w.write(dir, 'a', 'changed');
  w.write(dir, 'new file', 'n');
  fs.unlinkSync(path.join(dir, 'b'));
  w.hg(dir, 'rename', 'c', 'd');
  w.write(dir, 'left', 'l');
  await w.fails(dir, 'commitStaged', { message: 'm' }, /^Nothing is staged to commit$/);
  hgChoose(dir, ['new file', 'b', 'd'], true);
  const result = await w.ok(dir, 'commitStaged', { message: '-m "quoted"\n\nbody', expectedBranch: 'main' });
  assert.deepEqual([result.hash, result.branch], [w.node(dir), 'main']);
  assert.equal(subject(dir), '-m "quoted"\n\nbody');
  assert.deepEqual(committed(dir), ['A d', 'A new file', 'R b', 'R c']);
  assert.equal(w.status(dir), 'M a\n? left');
  assert.equal(hgChosen(dir).size, 0);

  // A source deleted by hand after the copy.
  w.hg(dir, 'copy', 'd', 'e');
  fs.unlinkSync(path.join(dir, 'd'));
  hgChoose(dir, ['e'], true);
  await w.ok(dir, 'commitStaged', { message: 'moved' });
  assert.deepEqual(committed(dir), ['A e', 'R d']);
});

test('commitStaged amends, with or without files', { skip }, async () => {
  const dir = w.repo();
  w.write(dir, 'a', 'changed');
  await w.ok(dir, 'commitStaged', { message: 'reworded', amend: true });
  assert.equal(subject(dir), 'reworded');
  assert.equal(w.status(dir), 'M a');
  hgChoose(dir, ['a'], true);
  await w.ok(dir, 'commitStaged', { message: 'with a', amend: true });
  assert.equal(w.status(dir), '');
  assert.equal(w.hg(dir, 'log', '--template={rev}'), '0');
});

test('commitStaged commits a merge whole, and checks the message and the branch', { skip }, async () => {
  const dir = w.repo();
  const base = w.node(dir);
  const side = w.commit(dir, 's');
  w.hg(dir, 'update', '--quiet', base);
  w.commit(dir, 'm');
  w.hg(dir, 'merge', side);
  await w.fails(dir, 'commitStaged', {}, /^A commit message is required$/);
  await w.fails(dir, 'commitStaged', { message: ' ' }, /^A commit message is required$/);
  await w.fails(dir, 'commitStaged', { message: 'a\0' }, /must not contain a NUL byte/);
  await w.fails(dir, 'commitStaged', { message: 'x'.repeat(100_001) }, /too long/);
  await w.fails(dir, 'commitStaged', { message: 'm', expectedBranch: 'main' }, /the checked-out branch is now 'default'/);
  await w.ok(dir, 'commitStaged', { message: 'merge', expectedBranch: 'default' });
  assert.ok(w.node(dir, 'p2()') === '');
  assert.equal(w.hg(dir, 'log', '--rev=.', '--template={p2node}'), side);
});

test('createArchive writes the files of a ref, and nothing else', { skip }, async () => {
  const dir = w.repo();
  const first = w.node(dir);
  w.commit(dir, 'b');
  const absPath = path.join(w.folder('out'), 'a%b.tar');
  fs.mkdirSync(path.dirname(absPath));
  assert.deepEqual(await w.ok(dir, 'createArchive', { ref: first, refType: 'hash', absPath, format: 'tar' }), { ok: true, absPath, format: 'tar' });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- the system's tar, to read what was written
  assert.equal(cp.execFileSync('tar', ['tf', absPath], { encoding: 'utf8' }).trim(), 'a');
  await w.fails(dir, 'createArchive', { ref: first, refType: 'hash', absPath: 'rel.zip', format: 'zip' }, /absolute output path/);
  await w.fails(dir, 'createArchive', { ref: first, refType: 'hash', absPath, format: 'rar' }, /^Unsupported archive format 'rar'$/);
});

test('resetFileToRevision brings one file back, and chooses it', { skip }, async () => {
  const dir = w.repo();
  const first = w.node(dir);
  w.commit(dir, 'b');
  w.write(dir, 'a', 'changed');
  w.hg(dir, 'commit', '-m', 'change', 'a');
  const done = await w.ok(dir, 'resetFileToRevision', { commit: first, relPath: 'a' });
  assert.equal(done.path, 'a');
  assert.equal(w.read(dir, 'a'), 'a');
  assert.deepEqual([...hgChosen(dir)], ['a']);
  await w.fails(dir, 'resetFileToRevision', { commit: first, relPath: 'b' }, /^pathspec 'b' did not match/);
  assert.ok(w.exists(dir, 'b'));
  await w.fails(dir, 'resetFileToRevision', { commit: first, relPath: '../x' }, /outside the repository/);
  await w.fails(dir, 'resetFileToRevision', { commit: first }, /File path is required/);
});
