// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The reading of a branch in a worker (src/main/checks/branch-check.ts, src/workers/branch-check.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { Worker } = require('node:worker_threads');
const paths = require('../testing/paths');
const { write, tempDir, repository } = require('./helpers/checks-repo');

const { createBranchCheck } = require(paths.file('src/main/checks/branch-check.ts'));
const { NO_BASE } = require(paths.file('src/main/checks/branch-read.ts'));

const READ = { root: '/r', report: { risks: [] }, changes: [] };
const tick = () => new Promise((resolve) => setImmediate(resolve));

function readers() {
  const started = [];
  const start = (folder) => {
    const reader = Object.assign(new EventEmitter(), { folder, terminated: 0 });
    reader.terminate = async () => {
      reader.terminated += 1;
    };
    started.push(reader);
    return reader;
  };
  return { started, start };
}

test('what the worker read is answered and the worker is stopped', async () => {
  const { started, start } = readers();
  const asked = createBranchCheck(start)('/r');
  started[0].emit('message', { read: READ });
  assert.deepEqual(await asked, READ);
  assert.equal(started[0].terminated, 1);
});

test('a worker that says why it could not, fails, ends early or posts something else rejects with what happened', async () => {
  const cases = [
    [(r) => r.emit('message', { error: 'broken index' }), 'broken index'],
    [(r) => r.emit('message', { read: { root: 1 } }), 'undefined'],
    [(r) => r.emit('error', new Error('crashed')), 'crashed'],
    [(r) => r.emit('error', 'a string'), 'a string'],
    [(r) => r.emit('exit', 0), 'The branch could not be read.'],
  ];
  for (const [act, message] of cases) {
    const { started, start } = readers();
    const asked = createBranchCheck(start)('/r');
    act(started[0]);
    await assert.rejects(asked, { message });
  }
});

test('a reading that takes too long is stopped', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { started, start } = readers();
  const asked = createBranchCheck(start, 5000)('/r');
  const refused = assert.rejects(asked, { message: 'Reading the branch took too long.' });
  t.mock.timers.tick(5000);
  await refused;
  assert.equal(started[0].terminated, 1);
});

test('a repository with no main branch is not read again for ten minutes; another failure is tried again', async (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: 1_000_000 });
  const { started, start } = readers();
  const check = createBranchCheck(start);
  const fail = async (folder, error) => {
    const asked = assert.rejects(check(folder), { message: error });
    await tick();
    started.at(-1).emit('message', { error });
    await asked;
  };
  await fail('/a', NO_BASE);
  await assert.rejects(check('/a'), { message: NO_BASE });
  assert.equal(started.length, 1);
  await fail('/b', 'locked');
  await fail('/b', 'locked');
  assert.equal(started.length, 3);
  t.mock.timers.setTime(1_000_000 + 10 * 60_000);
  await fail('/a', NO_BASE);
  assert.equal(started.length, 4);
});

test('the real worker reads a repository off the main thread and says why it could not', async () => {
  const root = repository({ 'a.txt': '1\n' });
  write(root, { 'b.txt': '2\n' });
  const check = createBranchCheck();
  const read = await check(root);
  assert.deepEqual(read.changes, [{ status: 'A', path: 'b.txt' }]);
  await assert.rejects(check(tempDir()), { message: 'This session does not work in a git repository.' });
});

test('a worker started with no folder says so instead of reading where it runs', async () => {
  const worker = new Worker(paths.file('src/workers/branch-check.ts'), { workerData: {} });
  const message = await new Promise((resolve, reject) => worker.once('message', resolve).once('error', reject));
  assert.deepEqual(message, { error: 'No folder to read.' });
  await worker.terminate();
});

test('the worker file refuses to run outside a worker', () => {
  assert.throws(() => require(paths.file('src/workers/branch-check.ts')), { message: 'branch-check must run in a worker thread' });
});
