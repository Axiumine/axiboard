// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The queue of src/main/session-indexer.ts against a fake worker thread: what the worker's messages do to the status,
// the jobs that wait, and a worker that is no longer the current one.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const workerThreads = require('node:worker_threads');

const { SessionIndexer } = require(srcPaths.file('session-indexer'));

class FakeWorker extends EventEmitter {
  constructor(file, options) {
    super();
    this.file = file;
    this.options = options;
    this.posted = [];
    this.terminated = false;
    FakeWorker.instances.push(this);
  }
  postMessage(message) {
    this.posted.push(message);
  }
  unref() {}
  terminate() {
    this.terminated = true;
    return Promise.resolve(0);
  }
}

function setup(t) {
  FakeWorker.instances = [];
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.after(() => {
    workerThreads.Worker = real;
  });
  const seen = { status: [], changed: 0, errors: [] };
  const indexer = new SessionIndexer({
    projectsDir: '/projects',
    onStatus: (text, state) => seen.status.push([text, state]),
    onChanged: () => {
      seen.changed++;
    },
    onError: (err) => seen.errors.push(err),
  });
  return { indexer, seen, worker: () => FakeWorker.instances[0] };
}

test('the actions of the agents are read only when no other job waits', async (t) => {
  const { indexer, worker } = setup(t);
  void indexer.titles('claude');
  void indexer.activity();
  void indexer.folder('late');
  worker().emit('message', { type: 'done', count: 0 });
  assert.deepEqual(worker().posted.at(-1), { folders: ['late'] });
  worker().emit('message', { type: 'done', count: 0 });
  assert.deepEqual(worker().posted.at(-1), { activity: 'found' });
});

test('jobs run one at a time on one worker, and each done message says what to tell', async (t) => {
  const { indexer, seen, worker } = setup(t);
  const titles = indexer.titles('claude');
  assert.equal(FakeWorker.instances.length, 1);
  assert.deepEqual(worker().options, { workerData: { projectsDir: '/projects' } });
  assert.deepEqual(worker().posted, [{ harnessId: 'claude' }]);
  const populate = indexer.populate();
  assert.equal(indexer.reconcile(), populate, 'a full pass that waits already covers a reconcile');
  assert.deepEqual(worker().posted.length, 1, 'the second job waits');

  worker().emit('message', { type: 'progress', text: 'Reading' });
  worker().emit('message', { type: 'noise' });
  worker().emit('message', { type: 'done', count: 2 });
  assert.deepEqual(await titles, { type: 'done', count: 2 });
  assert.deepEqual(seen.status, [['Indexing sessions…', 'active']], 'the titles are routine: only the full pass speaks');
  assert.deepEqual(worker().posted[1], { force: true });

  worker().emit('message', { type: 'done', count: 0, changed: true });
  await populate;
  assert.equal(seen.changed, 1);
  assert.equal(indexer.initialComplete, true);
  assert.deepEqual(seen.status.at(-1), ['Sessions up to date', 'done']);
  worker().emit('message', { type: 'progress', text: 'Reading' });
  worker().emit('message', { type: 'done', count: 5 });
  assert.equal(seen.status.length, 2, 'what comes with no job is ignored');
});

test('the first pass that ends has the lists read again, even when it found nothing; a later one only when something changed', async (t) => {
  const { indexer, seen, worker } = setup(t);
  const populate = indexer.populate();
  worker().emit('message', { type: 'done', count: 0 });
  await populate;
  assert.equal(seen.changed, 1, 'a project made before any session shows once the first pass is done');
  const reconcile = indexer.reconcile();
  worker().emit('message', { type: 'done', count: 0 });
  await reconcile;
  assert.equal(seen.changed, 1);
});

test('a done message with an error is reported and does not complete the first pass', async (t) => {
  const { indexer, seen, worker } = setup(t);
  const folder = indexer.folder('a');
  worker().emit('message', { type: 'done', error: 'boom' });
  assert.deepEqual(await folder, { type: 'done', error: 'boom' });
  assert.deepEqual(seen.errors, ['boom']);
  assert.deepEqual(seen.status, [['Indexing failed: boom', 'error']]);
  assert.equal(seen.changed, 0);
  const reconcile = indexer.reconcile();
  worker().emit('message', { type: 'done', error: 'again' });
  await reconcile;
  assert.equal(indexer.initialComplete, false);
});

test('a worker that was closed no longer speaks for the indexer, and closing with no job is quiet', async (t) => {
  const { indexer, seen, worker } = setup(t);
  const pending = indexer.titles('claude');
  const old = worker();
  await indexer.close();
  assert.equal(old.terminated, true);
  assert.deepEqual(await pending, { error: 'Indexer closed' });
  old.emit('message', { type: 'progress', text: 'late' });
  old.emit('message', { type: 'done', count: 9 });
  assert.deepEqual(seen.status, []);
  assert.equal(indexer.current, null);
  await indexer.close();
  assert.equal(old.terminated, true);
});
