// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/project-search.ts that test/project-search.test.js leaves out: a file a replacement cannot write
// (it is skipped, said), and the worker of a search (replaced by a newer search of the same caller, failing, stopping, taking
// too long). The worker is a fake: its thread is not started.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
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
    if (String(file).includes('a.txt')) throw Object.assign(new Error('EACCES: permission denied'), { code: 'EACCES' });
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
    terminate() {
      this.terminated += 1;
      return Promise.resolve(0);
    }
  }
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.after(() => {
    workerThreads.Worker = real;
  });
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

// --- A replace is written whole, looks at the clock between two files and is never ended in the middle of a write ---

const replaceGate = require(srcPaths.file('replace-gate'));

function replaceFolder(t, files) {
  const root = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-replace-')));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  return root;
}

test('a file that cannot be written whole stays as it was, with no piece of the new text beside it', { skip: process.platform === 'win32' }, (t) => {
  const root = replaceFolder(t, { 'a.txt': 'foo here\n', 'b.txt': 'foo there\n' });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, data, ...rest) => {
    if (String(file).includes('a.txt')) {
      write(file, String(data).slice(0, 3), ...rest);
      throw Object.assign(new Error('ENOSPC: no space left on device'), { code: 'ENOSPC' });
    }
    return write(file, data, ...rest);
  });
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [{ path: 'a.txt' }, { path: 'b.txt' }] });
  assert.deepEqual([result.replaced, result.files, result.skipped.map((skip) => skip.path)], [1, 1, ['a.txt']]);
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'foo here\n');
  assert.equal(fs.readFileSync(path.join(root, 'b.txt'), 'utf8'), 'bar there\n');
  assert.deepEqual(fs.readdirSync(root).sort(), ['a.txt', 'b.txt']);
});

test('a replace keeps the mode of a file and writes through a link, which stays a link', { skip: process.platform === 'win32' }, (t) => {
  const root = replaceFolder(t, { 'real.sh': 'foo\n' });
  fs.chmodSync(path.join(root, 'real.sh'), 0o750);
  fs.symlinkSync('real.sh', path.join(root, 'link.sh'));
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [{ path: 'link.sh' }] });
  assert.deepEqual([result.replaced, result.files, result.skipped], [1, 1, []]);
  assert.equal(fs.lstatSync(path.join(root, 'link.sh')).isSymbolicLink(), true);
  assert.equal(fs.readFileSync(path.join(root, 'real.sh'), 'utf8'), 'bar\n');
  assert.equal(fs.statSync(path.join(root, 'real.sh')).mode & 0o777, 0o750);
});

test('a replace past its deadline stops between two files, says so and tells what it changed', (t) => {
  const root = replaceFolder(t, { 'a.txt': 'foo\n', 'b.txt': 'foo\n', 'c.txt': 'foo\n' });
  const files = [{ path: 'a.txt' }, { path: 'b.txt' }, { path: 'c.txt' }];
  // The clock passes the deadline once the first file is done.
  const realNow = Date.now;
  let looks = 0;
  t.mock.method(Date, 'now', () => realNow() + (looks++ >= 1 ? 10_000 : 0));
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files }, { deadline: realNow() + 5000 });
  assert.deepEqual(result, { ok: true, replaced: 1, files: 1, skipped: [], timedOut: true });
  assert.deepEqual(
    ['a.txt', 'b.txt', 'c.txt'].map((name) => fs.readFileSync(path.join(root, name), 'utf8')),
    ['bar\n', 'foo\n', 'foo\n'],
  );
});

test('a replace asked to stop by the other thread writes nothing more and says so', (t) => {
  const root = replaceFolder(t, { 'a.txt': 'foo\n', 'b.txt': 'foo\n' });
  const gate = replaceGate.createGate();
  assert.equal(replaceGate.requestStop(gate), true);
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [{ path: 'a.txt' }, { path: 'b.txt' }] }, { gate });
  assert.deepEqual(result, { ok: true, replaced: 0, files: 0, skipped: [], timedOut: true });
  assert.equal(fs.readFileSync(path.join(root, 'a.txt'), 'utf8'), 'foo\n');
});

test('a replace counts in the shared gate what it changed, files it could not write not included', { skip: process.platform === 'win32' }, (t) => {
  const root = replaceFolder(t, { 'a.txt': 'foo foo\n', 'b.txt': 'foo\n' });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).includes('b.txt')) throw new Error('EIO: i/o error');
    return write(file, ...rest);
  });
  const gate = replaceGate.createGate();
  const result = search.replaceInRoot(root, { query: 'foo', replace: 'bar', files: [{ path: 'a.txt' }, { path: 'b.txt' }] }, { gate });
  assert.deepEqual([result.replaced, result.files], [2, 1]);
  assert.deepEqual(replaceGate.changesOf(gate), { files: 1, matches: 2 });
  assert.equal(replaceGate.beginWrite(gate), true, 'the gate is given back after each write, written or not');
});

test('a replace is given a deadline and a gate, and it is not ended while a write is under way', async (t) => {
  const made = fakeWorkers(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const running = search.replace(here, { query: 'a', replace: 'b' });
  const { workerData } = made[0].options;
  assert.equal(workerData.type, 'replace');
  assert.equal(workerData.deadline > Date.now(), true);
  assert.equal(workerData.deadline - Date.now() <= 60_000, true);
  assert.equal(replaceGate.beginWrite(workerData.gate), true);
  t.mock.timers.tick(65_000);
  assert.equal(made[0].terminated, 0, 'the worker is writing a file');
  t.mock.timers.tick(50);
  assert.equal(made[0].terminated, 0, 'and still is');
  replaceGate.endWrite(workerData.gate, 4);
  t.mock.timers.tick(50);
  assert.deepEqual(await running, { ok: true, replaced: 4, files: 1, skipped: [], timedOut: true });
  assert.equal(made[0].terminated, 1);
  assert.equal(replaceGate.beginWrite(workerData.gate), false, 'it writes nothing more');
});

test('a write that does not end is waited for ten seconds more, and then the worker is ended with the counts and a word on the last file', async (t) => {
  const made = fakeWorkers(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  let answer = null;
  const running = search.replace(here, { query: 'a', replace: 'b' }).then((result) => {
    answer = result;
  });
  const { workerData } = made[0].options;
  replaceGate.endWrite(workerData.gate, 0);
  assert.equal(replaceGate.beginWrite(workerData.gate), true);
  t.mock.timers.tick(65_000);
  // A tick runs a timer once: each of the polls of 50 ms is its own.
  for (let poll = 0; poll < 199; poll += 1) t.mock.timers.tick(50);
  await Promise.resolve();
  assert.equal(made[0].terminated, 0, 'still inside the ten seconds');
  assert.equal(answer, null);
  t.mock.timers.tick(50);
  assert.equal(made[0].terminated, 1, 'the worker is ended though its write did not');
  await running;
  assert.deepEqual(answer, { ok: true, replaced: 0, files: 0, skipped: [], timedOut: true, lastFileUnsure: true });
});

test('a replace whose worker answers keeps the answer, and its timer is cleared', async (t) => {
  const made = fakeWorkers(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const running = search.replace(here, { query: 'a', replace: 'b' });
  made[0].emit('message', { ok: true, replaced: 2, files: 1, skipped: [], timedOut: true });
  assert.deepEqual(await running, { ok: true, replaced: 2, files: 1, skipped: [], timedOut: true });
  t.mock.timers.tick(70_000);
  assert.equal(made[0].terminated, 1, 'ended once, by its answer, not again by the timer');
});
