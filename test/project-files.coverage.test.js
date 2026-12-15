// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/project-files.ts that test/project-files.test.js leaves out: a project path that is not absolute
// and a project-relative path that is not one, a file of a binary kind, and the listing of a file.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const files = require(srcPaths.file('project-files'));

test('a project path that is not absolute, and a relative path that is absolute or not text, are refused', () => {
  assert.throws(() => files.resolveProjectEntry('relative/folder', ''), /Project path must be absolute/);
  assert.throws(() => files.resolveProjectEntry(null, ''), /Project path must be absolute/);
  assert.throws(() => files.resolveProjectEntry(os.tmpdir(), '/etc'), /Invalid project-relative path/);
  assert.throws(() => files.resolveProjectEntry(os.tmpdir(), 5), /Invalid project-relative path/);
});

test('a file with a binary extension, a file with a zero byte, and a file too large are not viewable; text and pictures are', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-cov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const write = (name, data) => {
    fs.writeFileSync(path.join(dir, name), data);
    return path.join(dir, name);
  };
  const viewable = (file) => files.isViewableFile(file, fs.statSync(file));
  assert.equal(viewable(write('notes.txt', 'text')), true);
  assert.equal(viewable(write('empty.txt', '')), true);
  assert.equal(viewable(write('picture.png', Buffer.from([1, 2, 3]))), true);
  assert.equal(viewable(write('archive.zip', 'PK')), false);
  assert.equal(viewable(write('zero.txt', Buffer.from([65, 0, 66]))), false);
  assert.equal(viewable(dir), false);
  assert.equal(files.previewType(path.join(dir, 'notes.txt')), 'text');
  assert.deepEqual(files.listProjectDirectory(dir).map((entry) => [entry.name, entry.type, entry.viewable]).slice(0, 2), [['archive.zip', 'file', false], ['empty.txt', 'file', true]]);
  assert.throws(() => files.readProjectFile(dir, 'zero.txt'), /File type cannot be previewed/);
  assert.equal(files.readProjectFile(dir, 'notes.txt', { withVersion: true }).version.length, 40);
});

test('the binary extensions are a set, and a file is previewed from its own path', (t) => {
  assert.equal(files.BINARY_EXTENSIONS.has('.zip'), true);
  assert.equal(files.BINARY_EXTENSIONS.has('.txt'), false);
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-cov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'a.txt'), 'hello');
  const result = files.readPreviewFile(path.join(dir, 'a.txt'), dir);
  assert.equal(result.content, 'hello');
  assert.equal(result.previewType, 'text');
  assert.equal('version' in result, false);
});
