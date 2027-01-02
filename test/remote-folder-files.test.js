// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A file of the computer picked from a paired device (src/main/remote-folder-files.ts): what a folder holds, by name alone.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const paths = require('../testing/paths');

const { createRemoteApi } = require(paths.file('src/main/remote-api'));
const { listFolderFiles } = require(paths.file('src/main/remote-folder-files'));

function folder(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-pick-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.mkdirSync(path.join(dir, 'inside'));
  for (const name of ['b.txt', 'A.md', '.hidden']) fs.writeFileSync(path.join(dir, name), 'text');
  return dir;
}
const names = (list) => list.map(({ name }) => name);

test('a folder has its folders and its files by name, the hidden ones only when asked', async (t) => {
  const dir = folder(t);
  const listing = await listFolderFiles(dir);
  assert.deepEqual([listing.path, listing.parent, names(listing.folders), names(listing.files), listing.isCut], [dir, path.dirname(dir), ['inside'], ['A.md', 'b.txt'], false]);
  assert.deepEqual(listing.files[0], { name: 'A.md', path: path.join(dir, 'A.md') });
  assert.deepEqual(names((await listFolderFiles(dir, true)).files), ['.hidden', 'A.md', 'b.txt']);
});

test('a link to a file is a file, and one to a folder or to nothing is not', { skip: process.platform === 'win32' }, async (t) => {
  const dir = folder(t);
  fs.symlinkSync(path.join(dir, 'A.md'), path.join(dir, 'to-file'));
  fs.symlinkSync(path.join(dir, 'inside'), path.join(dir, 'to-folder'));
  fs.symlinkSync(path.join(dir, 'gone'), path.join(dir, 'to-nothing'));
  const listing = await listFolderFiles(dir);
  assert.deepEqual(names(listing.files), ['A.md', 'b.txt', 'to-file']);
  assert.deepEqual(names(listing.folders), ['inside', 'to-folder']);
});

test('a folder of thousands of files is cut, and says so', async (t) => {
  const dir = folder(t);
  for (let at = 0; at < 2001; at++) fs.writeFileSync(path.join(dir, `n${at}`), '');
  const { files, isCut } = await listFolderFiles(dir);
  assert.deepEqual([files.length, isCut], [2000, true]);
});

test('a device starts in the home, names a folder by its whole path, and is told why one cannot be read', async (t) => {
  const dir = folder(t);
  const api = createRemoteApi({ getHandler: () => null });
  const call = async (...params) => {
    const { result, error } = await api.call('list-folder-files', params, {});
    return error ?? result;
  };
  assert.equal((await call()).path, os.homedir());
  assert.equal((await call(null, null)).path, os.homedir());
  assert.deepEqual(names((await call(dir, true)).files), ['.hidden', 'A.md', 'b.txt']);
  assert.deepEqual(await call(path.join(dir, 'gone')), { error: 'Folder not found' });
  assert.match(await call('relative'), /Wrong parameter 1/);
});
