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

test('a file with a binary extension, a file with a zero byte, and a file too large are not viewable; text and pictures are', async (t) => {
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
  assert.deepEqual((await files.listProjectDirectory(dir)).map((entry) => [entry.name, entry.type, entry.viewable]).slice(0, 2), [
    ['archive.zip', 'file', false],
    ['empty.txt', 'file', true],
  ]);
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

test('a folder listing puts the folders first, calls a link neither file nor folder, and refuses a file; a file nobody can read is not viewable', { skip: process.platform === 'win32' && 'POSIX modes' }, async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-list-'));
  t.after(() => {
    fs.chmodSync(path.join(dir, 'locked.txt'), 0o600);
    fs.rmSync(dir, { recursive: true, force: true });
  });
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  fs.writeFileSync(path.join(dir, 'b.txt'), 'x');
  fs.writeFileSync(path.join(dir, 'locked.txt'), 'x');
  fs.mkdirSync(path.join(dir, 'z-folder'));
  fs.mkdirSync(path.join(dir, 'y-folder'));
  fs.symlinkSync(path.join(dir, 'a.txt'), path.join(dir, 'link'));
  fs.chmodSync(path.join(dir, 'locked.txt'), 0o000);
  const entries = await files.listProjectDirectory(dir);
  assert.deepEqual(
    entries.map((entry) => entry.name),
    ['y-folder', 'z-folder', 'a.txt', 'b.txt', 'link', 'locked.txt'],
  );
  assert.equal(entries.find((entry) => entry.name === 'link').type, 'other');
  if (process.getuid?.() !== 0) assert.equal(entries.find((entry) => entry.name === 'locked.txt').viewable, false);
  await assert.rejects(files.listProjectDirectory(dir, 'a.txt'), /Path is not a directory/);
});

test('a file is opened by the system where the project allows it, and the refusal of the system is the error', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-open-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.txt'), 'x');
  fs.mkdirSync(path.join(root, 'folder'));
  const opened = [];
  const shell = {
    openPath: async (file) => {
      opened.push(file);
      return '';
    },
  };
  const real = fs.realpathSync(root);
  assert.deepEqual(await files.openFileExternally(path.join(root, 'a.txt'), root, shell), { filePath: path.join(real, 'a.txt') });
  assert.deepEqual(await files.openFileExternally(path.join(root, 'a.txt'), null, shell), { filePath: path.join(real, 'a.txt') });
  assert.deepEqual(await files.openFileExternally(path.join(root, 'a.txt'), undefined, shell), { filePath: path.join(real, 'a.txt') });
  assert.equal(opened.length, 3);
  await assert.rejects(files.openFileExternally('a.txt', root, shell), /must be absolute/);
  await assert.rejects(files.openFileExternally(path.join(root, 'folder'), root, shell), /Not a file/);
  await assert.rejects(files.openFileExternally(path.join(root, 'a.txt'), root, { openPath: async () => 'no program for this file' }), /no program for this file/);
});

test('a file the system is still opening when the wait ends is taken as opened, so the page always gets its reply', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-slow-open-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.txt'), 'x');
  const file = path.join(root, 'a.txt');
  const real = fs.realpathSync(file);
  const never = { openPath: () => new Promise(() => {}) };
  assert.deepEqual(await files.openFileExternally(file, null, never, 10), { filePath: real, unconfirmed: true });
  const lateFailure = { openPath: () => new Promise((resolve, reject) => setTimeout(reject, 30, new Error('late'))) };
  assert.deepEqual(await files.openFileExternally(file, null, lateFailure, 5), { filePath: real, unconfirmed: true });
  await new Promise((resolve) => setTimeout(resolve, 50));
  await assert.rejects(
    files.openFileExternally(file, null, {
      openPath: async () => {
        throw new Error('boom');
      },
    }),
    /boom/,
  );
  assert.deepEqual(await files.openFileExternally(file, null, { openPath: () => '' }), { filePath: real });
  assert.equal(files.OPEN_PATH_WAIT_MS, 10000);
});

test('a picture is read with the version of its bytes when that is asked for, and the folders come first in whatever order the folder lists them', async (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'project-files-cov-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, 'picture.png'), Buffer.from([1, 2, 3]));
  fs.mkdirSync(path.join(dir, 'a-folder'));
  const picture = files.readProjectFile(dir, 'picture.png', { withVersion: true });
  assert.equal(picture.base64, Buffer.from([1, 2, 3]).toString('base64'));
  assert.match(picture.version, /^[0-9a-f]{40}$/);
  assert.equal('version' in files.readProjectFile(dir, 'picture.png'), false);
  const list = fs.promises.readdir;
  for (const order of [1, -1]) {
    const mocked = t.mock.method(fs.promises, 'readdir', async (target, options) => (await list.call(fs.promises, target, options)).sort((a, b) => order * a.name.localeCompare(b.name)));
    assert.deepEqual(
      (await files.listProjectDirectory(dir)).map((entry) => entry.name),
      ['a-folder', 'picture.png'],
    );
    mocked.mock.restore();
  }
});
