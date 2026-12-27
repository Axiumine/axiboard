// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const childProcess = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { defaultConcurrency, mapLimit, realPath, isWithin, walkBytes, duBytes, duMany } = require(srcPaths.file('disk-usage'));

function fixture(t) {
  const temp = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-disk-fs-')));
  t.after(() => fs.rmSync(temp, { recursive: true, force: true }));
  const dir = (...parts) => {
    const p = path.join(temp, ...parts);
    fs.mkdirSync(p, { recursive: true });
    return p;
  };
  return { temp, dir };
}

/** Runs `fn` as if the computer were `platform`. */
async function onPlatform(platform, fn) {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', { value: platform });
  try {
    return await fn();
  } finally {
    Object.defineProperty(process, 'platform', original);
  }
}

test('a few du run at once: at least two, never more than eight', () => {
  const n = defaultConcurrency();
  assert.ok(n >= 2 && n <= 8, String(n));
});

test('mapLimit runs a few at a time and keeps the order of the results', async () => {
  let running = 0;
  let peak = 0;
  const out = await mapLimit([5, 1, 4, 2, 3, 6, 7], 3, async (n) => {
    running++;
    peak = Math.max(peak, running);
    await new Promise((resolve) => setTimeout(resolve, n));
    running--;
    return n * 2;
  });
  assert.deepEqual(out, [10, 2, 8, 4, 6, 12, 14]);
  assert.equal(peak, 3);
  assert.deepEqual(await mapLimit([], 4, async () => 1), []);
  assert.deepEqual(await mapLimit(['a'], 0, async (item, index) => `${item}${index}`), ['a0'], 'at least one at a time');
});

test('realPath resolves a folder and says null for one that is not there', (t) => {
  const { dir, temp } = fixture(t);
  const real = dir('a');
  fs.symlinkSync(real, path.join(temp, 'link'));
  assert.equal(realPath(path.join(temp, 'link')), real);
  assert.equal(realPath(path.join(temp, 'nope')), null);
});

test('isWithin says whether a path is a folder or inside it', () => {
  const root = path.resolve('/work/demo');
  assert.equal(isWithin(root, root), true);
  assert.equal(isWithin(path.join(root, 'a', 'b'), root), true);
  assert.equal(isWithin(path.resolve('/work/other'), root), false);
  assert.equal(isWithin(path.resolve('/work'), root), false);
  assert.equal(isWithin(path.resolve('/work/demo-two'), root), false);
});

test('walkBytes adds up the files, skips links, and stops at the limit', async (t) => {
  const { dir, temp } = fixture(t);
  const d = dir('m');
  fs.writeFileSync(path.join(d, 'a.bin'), Buffer.alloc(100));
  fs.mkdirSync(path.join(d, 'sub'));
  fs.writeFileSync(path.join(d, 'sub', 'b.bin'), Buffer.alloc(50));
  fs.symlinkSync(path.join(d, 'a.bin'), path.join(d, 'link'));
  assert.equal(await walkBytes(d), 150, 'the link counts as nothing');
  assert.equal(await walkBytes(path.join(temp, 'nope')), 0, 'a folder that cannot be read');
  assert.ok((await walkBytes(d, 2)) < 150, 'it stops after two entries');
});

test('walkBytes counts a file it cannot stat as nothing', async (t) => {
  const { dir } = fixture(t);
  const d = dir('m');
  fs.writeFileSync(path.join(d, 'a.bin'), Buffer.alloc(100));
  t.mock.method(fs.promises, 'lstat', async () => {
    throw new Error('gone');
  });
  assert.equal(await walkBytes(d), 0);
});

test('duBytes and duMany measure real folders, each with its own size', async (t) => {
  const { dir } = fixture(t);
  const a = dir('a');
  const b = dir('b');
  const empty = dir('empty');
  fs.writeFileSync(path.join(a, 'x.bin'), Buffer.alloc(256 * 1024));
  fs.writeFileSync(path.join(b, 'y.bin'), Buffer.alloc(64 * 1024));
  const missing = path.join(a, 'missing');
  assert.ok((await duBytes(a)) >= 256 * 1024);
  assert.equal(await duBytes(missing), null);
  const sizes = await duMany([a, b, empty, missing], 2);
  assert.ok(sizes.get(a) >= 256 * 1024 && sizes.get(a) < 400 * 1024);
  assert.ok(sizes.get(b) >= 64 * 1024 && sizes.get(b) < 200 * 1024);
  assert.ok(sizes.get(empty) < 64 * 1024, 'an empty folder is measured too');
  assert.equal(sizes.get(missing), null, 'a folder that is not there has no size');
  assert.equal((await duMany([])).size, 0);
  assert.ok((await duMany([a])).get(a) >= 256 * 1024, 'as many at a time as the computer suits');
});

test('duMany splits many folders in groups, one du each', async (t) => {
  const { dir } = fixture(t);
  const dirs = Array.from({ length: 9 }, (_, i) => dir(`d${i}`));
  const calls = [];
  const original = childProcess.execFile;
  t.mock.method(childProcess, 'execFile', (...args) => {
    calls.push(args[1].slice(6));
    return original(...args);
  });
  const sizes = await duMany(dirs, 2);
  assert.equal(sizes.size, 9);
  assert.ok(calls.length > 1 && calls.length < 9, `${calls.length} du for 9 folders`);
  assert.deepEqual(calls.flat().sort(), [...dirs].sort(), 'every folder in one of them');
});

test('only the lines of du that are a size and a path count', async (t) => {
  t.mock.method(childProcess, 'execFile', (_command, _args, _options, callback) => {
    callback(null, 'junk\nx\t/skipped\n12\t/a\tb\n7\t/c\n\n');
  });
  const sizes = await duMany(['/a\tb', '/c', '/skipped']);
  assert.equal(sizes.get('/a\tb'), 12 * 1024, 'a path may hold a tab');
  assert.equal(sizes.get('/c'), 7 * 1024);
  assert.equal(sizes.get('/skipped'), null);
});

test('on Windows the folders are walked, not measured by du', async (t) => {
  const { dir } = fixture(t);
  const a = dir('a');
  const b = dir('b');
  fs.writeFileSync(path.join(a, 'x.bin'), Buffer.alloc(300));
  t.mock.method(childProcess, 'execFile', () => {
    throw new Error('no du on Windows');
  });
  await onPlatform('win32', async () => {
    assert.equal(await duBytes(a), 300);
    const sizes = await duMany([a, b]);
    assert.equal(sizes.get(a), 300);
    assert.equal(sizes.get(b), 0);
  });
});
