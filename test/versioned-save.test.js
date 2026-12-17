// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/versioned-save.ts and the two saves that use it: the phone's, which is limited to what it can show, and the window's file panel,
// which writes what it has, however long.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { saveText } = require(srcPaths.file('versioned-save'));
const { saveProjectFile } = require(srcPaths.file('remote-files'));
const { savePanelFile } = require(srcPaths.file('panel-save'));
const { MAX_PREVIEW_BYTES, sha1Hex } = require(srcPaths.file('project-files'));

/** The version of a text, as a reader of the file gets it. */
const sha1 = (text) => sha1Hex(Buffer.from(text));

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-versioned-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('text is written over a file, with its version, with none asked for or when the file still has the bytes that were read', (t) => {
  const file = path.join(folder(t), 'a.txt');
  fs.writeFileSync(file, 'read');
  assert.deepEqual(saveText(file, 'one'), { ok: true, version: sha1('one') });
  assert.deepEqual(saveText(file, 'two', sha1('one')), { ok: true, version: sha1('two') });
  assert.equal(fs.readFileSync(file, 'utf8'), 'two');
});

test('a file that changed since it was read is not written, and its version now is told', (t) => {
  const file = path.join(folder(t), 'a.txt');
  fs.writeFileSync(file, 'newer');
  assert.deepEqual(saveText(file, 'mine', sha1('read')), { ok: false, code: 'CHANGED', error: 'The file changed on the computer', version: sha1('newer') });
  assert.equal(fs.readFileSync(file, 'utf8'), 'newer');
});

test('a folder is not a file to write', (t) => {
  assert.deepEqual(saveText(folder(t), 'x'), { ok: false, error: 'This is not a file' });
});

test('the window saves a text over the size of a preview, and the file that it made, again; the phone is still refused one', (t) => {
  const dir = folder(t);
  const file = path.join(dir, 'big.txt');
  fs.writeFileSync(file, 'small');
  const deps = { path, fs };
  const big = 'x'.repeat(MAX_PREVIEW_BYTES + 10);
  const saved = savePanelFile(deps, file, big, { expectedVersion: sha1('small') });
  assert.deepEqual(saved, { ok: true, version: sha1(big) });
  assert.equal(fs.statSync(file).size, big.length);
  const bigger = `${big}more`;
  assert.deepEqual(savePanelFile(deps, file, bigger, { expectedVersion: saved.version }), { ok: true, version: sha1(bigger) }, 'the file is over the limit on disk now, and is saved again');
  assert.equal(fs.readFileSync(file, 'utf8'), bigger);
  assert.deepEqual(saveProjectFile(dir, 'big.txt', big, sha1(bigger)), { ok: false, error: 'The text is too long' });
  assert.equal(fs.readFileSync(file, 'utf8'), bigger);
});
