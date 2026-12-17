// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/made-folder.ts: a folder made and filled, and taken away again, by what this call made and nothing else.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { makeFolder } = require(srcPaths.file('made-folder'));

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-made-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}
const never = (err) => { throw err; };

test('a folder is made and filled, and stays', (t) => {
  const base = folder(t);
  const dir = path.join(base, 'project');
  makeFolder(dir, () => fs.writeFileSync(path.join(dir, 'CLAUDE.md'), 'brief'), never);
  assert.equal(fs.readFileSync(path.join(dir, 'CLAUDE.md'), 'utf8'), 'brief');
});

test('a fill that fails takes the folder away, and the first error is the one thrown', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'keep.txt'), 'mine');
  const dir = path.join(base, 'project');
  assert.throws(() => makeFolder(dir, () => { fs.writeFileSync(path.join(dir, 'a.md'), 'x'); throw new Error('disk full'); }, never), { message: 'disk full' });
  assert.deepEqual(fs.readdirSync(base), ['keep.txt']);
});

test('the folders above that this call made go too; the ones that were there stay with all that is in them', (t) => {
  const base = folder(t);
  fs.mkdirSync(path.join(base, 'there'));
  fs.writeFileSync(path.join(base, 'there', 'file.txt'), 'mine');
  const dir = path.join(base, 'there', 'new', 'deeper', 'project');
  assert.throws(() => makeFolder(dir, () => { throw new Error('no'); }, never), { message: 'no' });
  assert.deepEqual(fs.readdirSync(path.join(base, 'there')), ['file.txt']);
});

test('a folder that was there before is never removed, nor what is in it', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'old.txt'), 'mine');
  assert.throws(() => makeFolder(base, () => { fs.writeFileSync(path.join(base, 'new.txt'), 'x'); throw new Error('no'); }, never), { message: 'no' });
  assert.equal(fs.readFileSync(path.join(base, 'old.txt'), 'utf8'), 'mine');
});

test('a folder that cannot be made is reported with its own error, and nothing is left of the way to it', (t) => {
  const base = folder(t);
  fs.writeFileSync(path.join(base, 'a-file'), 'x');
  const dir = path.join(base, 'a-file', 'project');
  assert.throws(() => makeFolder(dir, () => {}, never), { code: 'ENOTDIR' });
  assert.deepEqual(fs.readdirSync(base), ['a-file']);
});

test('a folder that cannot be taken away is told to onError, and the error of the fill is still the one thrown', (t) => {
  const base = folder(t);
  const dir = path.join(base, 'project');
  t.mock.method(fs, 'rmSync', () => { throw new Error('EBUSY'); });
  const told = [];
  assert.throws(() => makeFolder(dir, () => { throw new Error('first'); }, (err) => told.push(err.message)), { message: 'first' });
  assert.deepEqual(told, ['EBUSY']);
  t.mock.restoreAll();
  assert.equal(fs.existsSync(dir), true);
});
