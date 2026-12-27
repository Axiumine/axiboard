// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-untracked-stats.ts: the lines of the untracked files, read a few at a time, with a limit on how many files and how
// many bytes: past it no count is given at all, which the views show as no number.
const srcPaths = require('../testing/paths');
const { test, mock, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { untrackedLineCounts } = require(srcPaths.file('git-untracked-stats'));

const dirs = [];
afterEach(() => {
  mock.restoreAll();
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

function folder() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-untracked-')));
  dirs.push(dir);
  return dir;
}
const put = (dir, name, content) => {
  fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
  fs.writeFileSync(path.join(dir, name), content);
};
const entries = (counts) => [...counts].sort(([a], [b]) => a.localeCompare(b));

test('the lines of a text file are counted, the last one too when it has no newline, and an empty file has none', async () => {
  const dir = folder();
  put(dir, 'a.txt', 'one\ntwo\n');
  put(dir, 'sub/b.txt', 'one\ntwo\nthree');
  put(dir, 'empty.txt', '');
  put(dir, 'blank.txt', '\n');
  assert.deepEqual(entries(await untrackedLineCounts(dir, ['a.txt', 'sub/b.txt', 'empty.txt', 'blank.txt'])), [
    ['a.txt', 2],
    ['blank.txt', 1],
    ['empty.txt', 0],
    ['sub/b.txt', 3],
  ]);
  assert.deepEqual(entries(await untrackedLineCounts(dir, [])), []);
});

test('a file that is binary, too big, a folder, outside the checkout or gone has no count, and the others still do', async () => {
  const dir = folder();
  put(dir, 'text.txt', 'a\n');
  put(dir, 'binary.bin', Buffer.from([1, 2, 0, 3, 10]));
  put(dir, 'big.txt', 'x'.repeat(2 * 1024 * 1024 + 1));
  put(dir, 'folder/inside.txt', 'x\n');
  put(path.dirname(dir), `${path.basename(dir)}-neighbour.txt`, 'x\n');
  dirs.push(`${dir}-neighbour.txt`);
  const wanted = ['binary.bin', 'big.txt', 'folder', 'gone.txt', '../' + `${path.basename(dir)}-neighbour.txt`, path.join(os.tmpdir(), 'elsewhere.txt'), 'text.txt'];
  assert.deepEqual(entries(await untrackedLineCounts(dir, wanted)), [['text.txt', 1]]);
});

test('a file that is gone between its size and its text has no count', async () => {
  const dir = folder();
  put(dir, 'a.txt', 'a\n');
  put(dir, 'b.txt', 'b\nb\n');
  const real = fs.promises.readFile;
  mock.method(fs.promises, 'readFile', (file, ...rest) => (String(file).endsWith('a.txt') ? Promise.reject(new Error('ENOENT')) : real.call(fs.promises, file, ...rest)));
  assert.deepEqual(entries(await untrackedLineCounts(dir, ['a.txt', 'b.txt'])), [['b.txt', 2]]);
});

test('past 1000 untracked files no file is counted', async () => {
  const dir = folder();
  put(dir, 'real.txt', 'a\n');
  const names = ['real.txt', ...Array.from({ length: 1000 }, (_, i) => `missing-${i}.txt`)];
  assert.equal(names.length, 1001);
  assert.deepEqual(entries(await untrackedLineCounts(dir, names)), []);
  assert.deepEqual(entries(await untrackedLineCounts(dir, names.slice(0, 1000))), [['real.txt', 1]]);
});

test('past 16 MB of untracked files to read in all no file is counted, and at 16 MB all are', async () => {
  const dir = folder();
  const chunk = `${'x'.repeat(1023)}\n`.repeat(2 * 1024);
  for (let i = 0; i < 9; i += 1) put(dir, `f${i}.txt`, chunk);
  assert.equal(chunk.length, 2 * 1024 * 1024);
  const names = Array.from({ length: 9 }, (_, i) => `f${i}.txt`);
  assert.equal((await untrackedLineCounts(dir, names)).size, 0, 'nine of 2 MB are 18 MB');
  assert.equal((await untrackedLineCounts(dir, names.slice(0, 8))).size, 8, 'eight of 2 MB are 16 MB');
});

test('the files are read four at a time, not all at once and not one after the other', async () => {
  const dir = folder();
  const names = Array.from({ length: 24 }, (_, i) => `f${i}.txt`);
  for (const name of names) put(dir, name, 'a\n');
  const real = fs.promises.readFile;
  let reading = 0;
  let most = 0;
  mock.method(fs.promises, 'readFile', async (...args) => {
    reading += 1;
    most = Math.max(most, reading);
    await new Promise((resolve) => setTimeout(resolve, 5));
    try {
      return await real.apply(fs.promises, args);
    } finally {
      reading -= 1;
    }
  });
  assert.equal((await untrackedLineCounts(dir, names)).size, 24);
  assert.equal(most, 4);
});
