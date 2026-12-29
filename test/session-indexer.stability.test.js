// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The queue of src/main/session-indexer.ts when its worker does not behave, against a fake worker thread: a job that
// goes silent, the signs of life that keep a long one going, a callback that throws, and the pause that grows when
// workers fail one after the other.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const { setTimeout: sleep } = require('node:timers/promises');
const workerThreads = require('node:worker_threads');

const { SessionIndexer } = require(srcPaths.file('session-indexer'));

class FakeWorker extends EventEmitter {
  constructor() {
    super();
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

function setup(t, options = {}) {
  FakeWorker.instances = [];
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  const seen = { status: [], changed: 0, errors: [] };
  const indexer = new SessionIndexer({
    projectsDir: '/projects',
    onStatus: (text, state) => seen.status.push([text, state]),
    onChanged: () => {
      seen.changed++;
    },
    onError: (err) => seen.errors.push(String(err.message ?? err)),
    ...options,
  });
  t.after(async () => {
    workerThreads.Worker = real;
    await indexer.close();
  });
  return { indexer, seen, worker: (n = 0) => FakeWorker.instances[n] };
}

test('a worker that says nothing for the limit is ended, its job fails, and the next job gets a new worker', async (t) => {
  const { indexer, seen, worker } = setup(t, { silenceLimitMs: 80, restartPauseMs: 10 });
  const stuck = indexer.folder('a');
  const next = indexer.folder('b');
  assert.deepEqual(await stuck, { error: 'Indexing stopped answering' });
  assert.equal(worker(0).terminated, true);
  assert.deepEqual(seen.errors, ['Indexing stopped answering']);
  assert.deepEqual(seen.status, [['Indexing failed: Indexing stopped answering', 'error']]);
  assert.equal(indexer.current?.key, undefined, 'the next job waits for the pause');
  await sleep(25);
  assert.equal(FakeWorker.instances.length, 2, 'the next job runs on a new worker');
  assert.deepEqual(worker(1).posted, [{ folders: ['b'] }]);
  worker(0).emit('exit', 1);
  worker(0).emit('message', { type: 'done', count: 9 });
  assert.equal(indexer.current.key, 'folder:b', 'the ended worker no longer speaks for the indexer');
  worker(1).emit('message', { type: 'done', count: 1 });
  assert.deepEqual(await next, { type: 'done', count: 1 });
});

test('progress and the heartbeat of the worker keep a long job going, and a silence after them ends it', async (t) => {
  const { indexer, worker } = setup(t, { silenceLimitMs: 300, restartPauseMs: 5 });
  const long = indexer.populate();
  for (const message of [{ type: 'progress', text: 'Indexing folders (1/9)…' }, { type: 'alive' }, { type: 'alive' }, { type: 'progress', text: 'Indexing folders (2/9)…' }]) {
    // More than the limit in all, and far from it each time, on a busy computer too.
    await sleep(100);
    worker().emit('message', message);
  }
  assert.equal(worker().terminated, false, 'more than the limit has passed in all, never that long in silence');
  worker().emit('message', { type: 'done', count: 4 });
  assert.deepEqual(await long, { type: 'done', count: 4 });
  await sleep(400);
  assert.equal(worker().terminated, false, 'a job that is done is not watched any more');
  const silent = indexer.folder('x');
  worker().emit('message', { type: 'alive' });
  assert.deepEqual(await silent, { error: 'Indexing stopped answering' });
});

test('a callback that throws does not stop the job from settling or the next job from starting', async (t) => {
  const errors = [];
  const original = console.error;
  console.error = (...args) => errors.push(args.map(String).join(' '));
  t.after(() => {
    console.error = original;
  });
  const { indexer, worker } = setup(t, {
    onStatus: () => {
      throw new Error('status sink is broken');
    },
    onChanged: () => {
      throw new Error('changed sink is broken');
    },
    onError: () => {
      throw new Error('error sink is broken');
    },
  });
  const first = indexer.populate();
  const second = indexer.titles('claude');
  worker().emit('message', { type: 'progress', text: 'Reading' });
  worker().emit('message', { type: 'done', count: 1, changed: true });
  assert.deepEqual(await first, { type: 'done', count: 1, changed: true });
  assert.deepEqual(worker().posted.at(-1), { harnessId: 'claude' }, 'the next job started');
  worker().emit('message', { type: 'done', error: 'boom' });
  assert.deepEqual(await second, { type: 'done', error: 'boom' });
  worker().emit('error', new Error('crash'));
  assert.equal(errors.filter((line) => line.includes('a callback failed')).length >= 6, true);
  assert.match(errors.join('\n'), /status sink is broken/);
  assert.match(errors.join('\n'), /changed sink is broken/);
  assert.match(errors.join('\n'), /error sink is broken/);
});

test('a worker that fails at once is not started again at once: the pause doubles with each failure in a row', async (t) => {
  const { indexer, worker } = setup(t, { restartPauseMs: 40 });
  const first = indexer.folder('a');
  worker(0).emit('exit', 1);
  assert.deepEqual(await first, { error: 'Indexing worker exited (1)' });
  assert.equal(indexer.failures, 1);

  const begun = Date.now();
  const second = indexer.folder('b');
  assert.equal(FakeWorker.instances.length, 1, 'not started while the pause lasts');
  const queued = indexer.folder('c');
  assert.equal(indexer.folder('c'), queued, 'what is asked meanwhile is queued, and coalesced');
  await sleep(60);
  assert.equal(FakeWorker.instances.length, 2);
  assert.ok(Date.now() - begun >= 35, 'the first pause is the base one');
  worker(1).emit('error', new Error('crash again'));
  assert.deepEqual(await second, { error: 'crash again' });
  assert.equal(indexer.failures, 2);
  assert.ok(indexer.pausedUntil - Date.now() > 50, 'the second pause is twice the base one');

  indexer.pausedUntil = 0;
  indexer.folder('d');
  worker(2).emit('message', { type: 'done', count: 0 });
  assert.equal(indexer.failures, 0, 'a job that is answered ends the run of failures');
});

test('the pause stops at its largest, and closing ends what waits for it', async (t) => {
  const { indexer, seen } = setup(t, { restartPauseMs: 20_000 });
  indexer.failures = 5;
  indexer.noteFailure();
  assert.ok(indexer.pausedUntil - Date.now() <= 30_000, 'a minute and more of waiting would be too long');
  const waiting = indexer.folder('a');
  assert.equal(FakeWorker.instances.length, 0);
  assert.ok(indexer.resumeTimer, 'it will start when the pause ends');
  indexer.folder('b');
  await indexer.close();
  assert.deepEqual(await waiting, { error: 'Indexer closed' });
  assert.equal(indexer.resumeTimer, null);
  assert.deepEqual(seen.status, []);
});
