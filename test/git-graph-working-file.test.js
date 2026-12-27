// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-graph-working-file.ts: the working-tree side of a diff, held to what the viewer shows for a file.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { readWorkingFile } = require(srcPaths.file('git-graph-working-file'));

const dirs = [];
afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});
function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-working-file-')));
  dirs.push(dir);
  return dir;
}

test('a text file is read, the empty one too', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'héllo\n');
  fs.writeFileSync(path.join(dir, 'empty.txt'), '');
  assert.deepEqual(await readWorkingFile(path.join(dir, 'a.txt')), { content: 'héllo\n' });
  assert.deepEqual(await readWorkingFile(path.join(dir, 'empty.txt')), { content: '' });
});

test('a file that is not there, a path through a file, and a folder are empty', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  fs.mkdirSync(path.join(dir, 'folder'));
  assert.deepEqual(await readWorkingFile(path.join(dir, 'gone.txt')), { content: '' });
  assert.deepEqual(await readWorkingFile(path.join(dir, 'a.txt', 'below')), { content: '' });
  assert.deepEqual(await readWorkingFile(path.join(dir, 'folder')), { content: '' });
});

test('a file over 2 MB, a binary extension and a NUL byte in the first 8192 bytes are told as the viewer tells them', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'big.txt'), 'x'.repeat(2 * 1024 * 1024 + 1));
  fs.writeFileSync(path.join(dir, 'exactly.txt'), 'x'.repeat(2 * 1024 * 1024));
  fs.writeFileSync(path.join(dir, 'archive.ZIP'), 'plain text in a zip');
  fs.writeFileSync(path.join(dir, 'nul.txt'), Buffer.concat([Buffer.alloc(8191, 97), Buffer.from([0])]));
  fs.writeFileSync(path.join(dir, 'late-nul.txt'), Buffer.concat([Buffer.alloc(8192, 97), Buffer.from([0])]));
  assert.deepEqual(await readWorkingFile(path.join(dir, 'big.txt')), { error: 'File is too large to preview' });
  assert.equal((await readWorkingFile(path.join(dir, 'exactly.txt'))).content.length, 2 * 1024 * 1024);
  assert.deepEqual(await readWorkingFile(path.join(dir, 'archive.ZIP')), { error: 'File type cannot be previewed' });
  assert.deepEqual(await readWorkingFile(path.join(dir, 'nul.txt')), { error: 'File type cannot be previewed' });
  assert.equal((await readWorkingFile(path.join(dir, 'late-nul.txt'))).content.length, 8193, 'the viewer looks at the first 8192 bytes only');
});

test('a file that cannot be opened or read is told with the system words, and the file is closed', async () => {
  const dir = folder();
  fs.writeFileSync(path.join(dir, 'a.txt'), 'x');
  const real = fs.promises.open;
  mock.method(fs.promises, 'open', () => Promise.reject(Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' })));
  assert.deepEqual(await readWorkingFile(path.join(dir, 'a.txt')), { error: 'Could not read the file: EACCES: permission denied' });
  mock.restoreAll();
  let closed = 0;
  mock.method(fs.promises, 'open', async (...args) => {
    const handle = await real.apply(fs.promises, args);
    return {
      stat: () => Promise.reject(Object.assign(new Error('EIO: i/o error'), { code: 'EIO' })),
      close: () => {
        closed += 1;
        return handle.close();
      },
    };
  });
  assert.deepEqual(await readWorkingFile(path.join(dir, 'a.txt')), { error: 'Could not read the file: EIO: i/o error' });
  assert.equal(closed, 1);
});
