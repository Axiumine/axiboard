// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/project-search.ts that test/project-search.test.js leaves out: a file a replacement cannot write
// (it is skipped, said), and the worker of a search (replaced by a newer search of the same caller, failing, stopping, taking
// too long). The worker is a fake: its thread is not started.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const fs = require('fs');
const os = require('os');
const path = require('path');
const workerThreads = require('worker_threads');

const search = require(srcPaths.file('project-search'));

test('a file a replacement cannot write is skipped with the reason, and the others are changed', (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-search-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.writeFileSync(path.join(root, 'a.txt'), 'foo here\n');
  fs.writeFileSync(path.join(root, 'b.txt'), 'foo there\n');
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('a.txt')) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
    return write(file, ...rest);
  });
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [{ path: 'a.txt' }, { path: 'b.txt' }] });
  assert.equal(result.ok, true);
  assert.deepEqual([result.replaced, result.files], [1, 1]);
  assert.equal(result.skipped.length, 1);
  assert.equal(result.skipped[0].path, 'a.txt');
  assert.match(result.skipped[0].reason, /permission denied/);
});

/** Worker threads that are objects: each is in `made`, and a test says what it does. */
function fakeWorkers(t) {
  const made = [];
  class FakeWorker extends EventEmitter {
    constructor(file, options) {
      super();
      this.terminated = 0;
      Object.assign(this, { file, options });
      made.push(this);
    }
    terminate() { this.terminated += 1; return Promise.resolve(0); }
  }
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.after(() => { workerThreads.Worker = real; });
  return made;
}

const here = os.tmpdir();

test('a newer search of the same caller replaces the one before it; another caller does not', async (t) => {
  const made = fakeWorkers(t);
  const first = search.search(here, { query: 'a' }, { caller: 'window-1' });
  const other = search.search(here, { query: 'a' }, { caller: 'window-2' });
  const second = search.search(here, { query: 'b' }, { caller: 'window-1' });
  assert.deepEqual(await first, { ok: false, cancelled: true, error: 'A newer search replaced this one' });
  assert.equal(made[0].terminated, 1);
  assert.equal(made[1].terminated, 0);
  made[1].emit('message', { ok: true, matchCount: 0, files: [] });
  made[2].emit('message', { ok: true, matchCount: 3, files: [] });
  assert.equal((await other).matchCount, 0);
  assert.equal((await second).matchCount, 3);
  assert.equal(made[2].options.workerData.type, 'search');
  assert.match(made[2].file, /search-files/);
});

test('a worker that fails or stops ends the search with its reason; a folder that is not one is refused before any worker', async (t) => {
  const made = fakeWorkers(t);
  const failing = search.replace(here, { query: 'a', replace: 'b' });
  made[0].emit('error', new Error('out of memory'));
  assert.deepEqual(await failing, { ok: false, error: 'out of memory' });
  const stopped = search.search(here, { query: 'a' });
  made[1].emit('exit', 1);
  assert.deepEqual(await stopped, { ok: false, error: 'The search stopped' });
  assert.deepEqual(await search.search(path.join(here, 'no-such-folder-here'), { query: 'a' }), { ok: false, error: 'Folder not found' });
  assert.deepEqual(await search.replace('relative', { query: 'a' }), { ok: false, error: 'Folder not found' });
  assert.equal(made.length, 2);
});

test('a search that takes more than a minute is ended, and its worker with it', async (t) => {
  const made = fakeWorkers(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const slow = search.search(here, { query: 'a' });
  t.mock.timers.tick(65_000);
  assert.deepEqual(await slow, { ok: false, error: 'The search took too long' });
  assert.equal(made[0].terminated, 1);
});

test('the largest file a search reads, and the listing of a folder', (t) => {
  assert.equal(search.MAX_FILE_BYTES, 2 * 1024 * 1024);
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-search-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'src'));
  fs.writeFileSync(path.join(root, 'src', 'a.js'), 'x');
  assert.deepEqual(search.listFiles(root), ['src/a.js']);
});
