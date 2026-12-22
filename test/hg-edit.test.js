// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const { readEditableFile, saveEditedFile } = require(srcPaths.file('hg-edit'));

test('a changed file is compared with the parent’s copy', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n', old: 'o\n', same: 's\n' });
  fx.write(repo, { a: '2\n', new: 'n\n' });
  fx.hg(repo, ['rename', 'old', 'renamed']);
  const a = await readEditableFile(repo, 'a');
  assert.deepEqual([a.content, a.base], ['2\n', '1\n']);
  assert.match(a.version, /^[0-9a-f]{40}$/);
  assert.equal((await readEditableFile(repo, 'new')).base, '');
  assert.equal((await readEditableFile(repo, 'renamed')).base, 'o\n');
  assert.equal((await readEditableFile(repo, 'same')).base, 's\n');
  const conflicted = await readEditableFile(fx.mergingRepo(t), 'f.txt');
  assert.equal(conflicted.base, conflicted.content);
});

test('only a plain text file of the repository can be edited', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n', 'd/b': '1\n' });
  fx.write(repo, { big: 'x'.repeat(2_000_001), bin: 'a\0' });
  await assert.rejects(readEditableFile(repo, 'none'), { code: 'MISSING' });
  await assert.rejects(readEditableFile(repo, 'a/b'), { code: 'ENOTDIR' });
  await assert.rejects(readEditableFile(repo, 'd'), { code: 'NOT_FILE' });
  await assert.rejects(readEditableFile(repo, 'big'), { code: 'TOO_BIG' });
  await assert.rejects(readEditableFile(repo, 'bin'), { code: 'BINARY' });
  await assert.rejects(readEditableFile(repo, '.hg/requires'), /outside the repository/);
  await assert.rejects(saveEditedFile(repo, '.hg/hgrc', '[hooks]\n'), /outside the repository/);
});

test('links do not lead out of the repository or into .hg', { skip: fx.skipPosix }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n', 'd/b': '1\n' });
  const outside = fx.tempDir(t);
  fx.write(outside, { secret: 's\n' });
  fs.symlinkSync('a', path.join(repo, 'link'));
  fs.symlinkSync(outside, path.join(repo, 'out'));
  fs.symlinkSync('.hg', path.join(repo, 'meta'));
  fs.symlinkSync('d', path.join(repo, 'alias'));
  await assert.rejects(readEditableFile(repo, 'link'), { code: 'LINK' });
  await assert.rejects(readEditableFile(repo, 'out/secret'), /outside the repository/);
  await assert.rejects(saveEditedFile(repo, 'meta/requires', 'x'), /outside the repository/);
  assert.equal((await readEditableFile(repo, 'alias/b')).content, '1\n');
});

test('saving does not overwrite a file changed since it was read', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { a: '1\n' });
  const { version } = await readEditableFile(repo, 'a');
  const saved = await saveEditedFile(repo, 'a', '2\n', version);
  assert.equal(saved.ok, true);
  const stale = await saveEditedFile(repo, 'a', '3\n', version);
  assert.deepEqual(stale, { ok: false, code: 'CHANGED', error: 'The file changed on disk after it was opened', version: saved.version });
  assert.equal(fx.read(repo, 'a'), '2\n');
  assert.equal((await saveEditedFile(repo, 'a', '4\n')).ok, true);
  await assert.rejects(saveEditedFile(repo, 'a', 5), /No text to save/);
});
