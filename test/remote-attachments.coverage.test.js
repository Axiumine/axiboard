// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/remote-attachments.ts that test/remote-attachments.test.js leaves out: a file that cannot be made or
// written (nothing stays, and the phone is told), and a folder that cannot be looked at.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createAttachments } = require(srcPaths.file('remote-attachments'));

function tempDir(t) {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'ax-attach-cov-')));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

const NOW = () => new Date('2026-03-04T05:06:07').getTime();

test('a file that cannot be made is a failure, and one that cannot be written leaves nothing behind', (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = path.join(tempDir(t), 'attachments');
  const attachments = createAttachments({ dir, now: NOW });
  const open = fs.openSync;
  t.mock.method(fs, 'openSync', (file, ...rest) => {
    if (String(file).endsWith('denied.txt')) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return open(file, ...rest);
  });
  assert.deepEqual(attachments.save('s1', 'denied.txt', Buffer.from('x')), { ok: false, error: 'Could not save the file' });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (typeof target === 'number') throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    return write(target, ...rest);
  });
  assert.deepEqual(attachments.save('s1', 'full.txt', Buffer.from('x')), { ok: false, error: 'Could not save the file' });
  assert.deepEqual(fs.readdirSync(path.join(dir, 's1')), [], 'the half-written file is removed');
});

test('a session folder that cannot be looked at is not pruned and does not stop the save', (t) => {
  const dir = path.join(tempDir(t), 'attachments');
  const attachments = createAttachments({ dir, now: NOW });
  assert.equal(attachments.save('old', 'a.txt', Buffer.from('x')).ok, true);
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (target, ...rest) => {
    if (String(target).endsWith(`${path.sep}old`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return lstat(target, ...rest);
  });
  assert.equal(attachments.save('new', 'b.txt', Buffer.from('y')).ok, true);
  assert.equal(attachments.save('old', 'c.txt', Buffer.from('z')).ok, false, 'the folder of a session that cannot be looked at is not usable');
});

test('with the clock of the system, a file that cannot be written and cannot be removed again is still an answer', (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = path.join(tempDir(t), 'attachments');
  const attachments = createAttachments({ dir });
  const saved = attachments.save('s1', 'a.txt', Buffer.from('x'));
  assert.equal(saved.ok, true);
  assert.match(path.basename(saved.path), /^\d{8}-\d{6}-a\.txt$/);
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (target, ...rest) => {
    if (typeof target === 'number') throw new Error('ENOSPC');
    return write(target, ...rest);
  });
  t.mock.method(fs, 'unlinkSync', () => {
    throw new Error('EPERM');
  });
  assert.deepEqual(attachments.save('s1', 'b.txt', Buffer.from('y')), { ok: false, error: 'Could not save the file' });
});

test('a folder of attachments that is not a folder any more, a file that cannot be looked at and a folder that cannot be removed do not stop the save', (t) => {
  t.mock.method(console, 'error', () => {});
  const dir = path.join(tempDir(t), 'attachments');
  const attachments = createAttachments({ dir, now: NOW });
  attachments.save('old', 'a.txt', Buffer.from('x'));
  const lstat = fs.lstatSync;
  t.mock.method(fs, 'lstatSync', (target, ...rest) => {
    if (String(target).endsWith('a.txt')) throw new Error('EACCES');
    return lstat(target, ...rest);
  });
  t.mock.method(fs, 'rmdirSync', () => {
    throw new Error('ENOTEMPTY');
  });
  assert.equal(attachments.save('new', 'b.txt', Buffer.from('y')).ok, true);
  t.mock.restoreAll();
  fs.rmSync(dir, { recursive: true, force: true });
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    if (String(target) === dir) throw new Error('EACCES');
    return readdir(target, ...rest);
  });
  assert.equal(attachments.save('again', 'c.txt', Buffer.from('z')).ok, true);
});

test('a session folder that cannot be listed is left as it is and does not stop the save', (t) => {
  const dir = path.join(tempDir(t), 'attachments');
  const attachments = createAttachments({ dir, now: NOW });
  attachments.save('old', 'a.txt', Buffer.from('x'));
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    if (String(target).endsWith(`${path.sep}old`)) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return readdir(target, ...rest);
  });
  assert.equal(attachments.save('new', 'b.txt', Buffer.from('y')).ok, true);
  t.mock.restoreAll();
  assert.deepEqual(fs.readdirSync(path.join(dir, 'old')).length, 1, 'the folder that could not be listed was not touched');
});
