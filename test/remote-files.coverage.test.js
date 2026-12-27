// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-files.ts that test/remote-files.test.js leaves out: files and folders that cannot be made,
// saved, read or moved (the phone is told why), the explorer's other actions for a phone (paste, the file's history, search
// and replace), and the first drive letters that answer.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const files = require(srcPaths.file('remote-files'));

function project(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'remote-files-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('a folder is not made where a file is, and a folder that cannot be made says why', (t) => {
  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'file.txt'), 'x');
  assert.deepEqual(files.createFolder(path.join(dir, 'file.txt'), 'inner'), { ok: false, error: 'Not a folder' });
  const mkdir = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (target, ...rest) => {
    if (String(target).endsWith('broken')) throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return mkdir(target, ...rest);
  });
  assert.deepEqual(files.createFolder(dir, 'broken'), { ok: false, error: 'ENOSPC: no space left on device' });
});

test('a save, a read and a download of a file that fails in the middle are answers, not throws', (t) => {
  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'text');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (String(target).includes('a.txt')) throw Object.assign(new Error('EROFS: read-only file system'), { code: 'EROFS' });
    return write(target, ...rest);
  });
  assert.deepEqual(files.saveProjectFile(dir, 'a.txt', 'new'), { ok: false, error: 'EROFS: read-only file system' });
  t.mock.method(fs, 'readSync', () => {
    throw Object.assign(new Error('EIO: i/o error'), { code: 'EIO' });
  });
  assert.deepEqual(files.readProjectFileChunk(dir, 'a.txt', 0), { ok: false, error: 'EIO: i/o error' });
});

test('an upload that cannot be moved to another disk is copied there, and a part that cannot be opened says why', async (t) => {
  const dir = project(t);
  const uploads = project(t);
  fs.mkdirSync(path.join(dir, 'up'));
  const shell = { trashItem: async () => {} };
  const phone = files.createPhoneFiles({ roots: () => [dir], shell, uploadsDir: uploads });
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith('.part')) throw Object.assign(new Error('EXDEV: cross-device link not permitted'), { code: 'EXDEV' });
    return rename(from, to);
  });
  const done = await phone.upload(dir, 'up', 'big.bin', { upload: 'eeeeeeeeeeeeeeee1', offset: 0, base64: Buffer.from('bytes').toString('base64'), last: true });
  assert.equal(done.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, 'up', 'big.bin'), 'utf8'), 'bytes');
  assert.deepEqual(fs.readdirSync(uploads), [], 'the part is removed after the copy');
  t.mock.restoreAll();
  // The second piece of an upload whose part cannot be opened.
  await phone.upload(dir, 'up', 'more.bin', { upload: 'ffffffffffffffff1', offset: 0, base64: 'AAAA' });
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', (target, flags, ...rest) => {
    if (String(target).endsWith('.part') && flags === 'r+') throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return open(target, flags, ...rest);
  });
  assert.deepEqual(await phone.upload(dir, 'up', 'more.bin', { upload: 'ffffffffffffffff1', offset: 3, base64: 'AAAA' }), { ok: false, error: 'EACCES: permission denied' });
});

test('the explorer for a phone: paste, the history of a file, search and replace, each only inside a known folder', async (t) => {
  const dir = project(t);
  fs.writeFileSync(path.join(dir, 'a.txt'), 'find me\n');
  fs.mkdirSync(path.join(dir, 'sub'));
  const phone = files.createPhoneFiles({ roots: () => [dir], shell: { trashItem: async () => {} } });
  const pasted = await phone.paste(dir, 'a.txt', dir, 'sub', 'copy');
  assert.equal(pasted.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, 'sub', 'a.txt'), 'utf8'), 'find me\n');
  assert.deepEqual(await phone.paste(dir, 'a.txt', dir, 'sub', 'steal'), { ok: false, error: 'Unknown paste mode' });
  assert.deepEqual(await phone.paste('/elsewhere', 'a.txt', dir, 'sub', 'copy'), { ok: false, error: 'Not a folder of a project' });
  assert.deepEqual(await phone.timeline(dir, 'a.txt'), { ok: true, repoRoot: null, entries: [] });
  assert.deepEqual(await phone.timelineDiff(dir, 'a.txt', 'abc', 'a.txt', undefined), { ok: false, error: 'This file is not in a Git repository' });
  const found = await phone.search(dir, { query: 'find' }, { device: { id: 'phone-1' } });
  assert.equal(found.ok, true);
  assert.equal(found.matchCount, 2);
  assert.equal((await phone.search(dir, { query: 'find' })).ok, true, 'a phone without an id is "phone"');
  assert.deepEqual(await phone.search('/elsewhere', { query: 'find' }), { ok: false, error: 'Not a folder of a project' });
  const replaced = await phone.replace(dir, { query: 'find', replace: 'seek', files: [{ path: 'a.txt' }] });
  assert.equal(replaced.replaced, 1);
  assert.equal(fs.readFileSync(path.join(dir, 'a.txt'), 'utf8'), 'seek me\n');
  assert.deepEqual(await phone.replace('/elsewhere', { query: 'a' }), { ok: false, error: 'Not a folder of a project' });
});

test('the module offers the piece-by-piece upload by its name, and the drives are asked with the real fs when none is given', async () => {
  assert.equal(typeof files.uploadProjectFileChunk, 'function');
  const drives = await files.listDrives();
  assert.ok(Array.isArray(drives));
});

test('the drives that answer are listed in order, and one that is already being asked is not asked again', async () => {
  const seen = [];
  let release;
  const gate = new Promise((resolve) => {
    release = resolve;
  });
  const access = async (dir) => {
    seen.push(dir);
    if (dir === 'C:\\') await gate;
    if (dir === 'D:\\') throw new Error('no such drive');
  };
  const first = files.listDrives(access);
  const second = files.listDrives(access);
  await new Promise((resolve) => setImmediate(resolve));
  release();
  const [one, two] = await Promise.all([first, second]);
  assert.deepEqual(one, two);
  assert.equal(seen.filter((dir) => dir === 'C:\\').length, 1);
  assert.ok(one.some((drive) => drive.path === 'C:\\'));
  assert.ok(!one.some((drive) => drive.path === 'D:\\'));
});
