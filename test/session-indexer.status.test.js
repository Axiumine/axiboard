// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What src/main/session-indexer.ts says in the status bar, against a fake worker thread and a mocked clock: the first
// pass, a job that takes long and a failure. The refreshes that follow every write of a running session say nothing.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const workerThreads = require('node:worker_threads');

const { SessionIndexer } = require(srcPaths.file('session-indexer'));

class FakeWorker extends EventEmitter {
  postMessage() {}
  unref() {}
  terminate() {
    return Promise.resolve(0);
  }
}

function setup(t) {
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.mock.timers.enable({ apis: ['setTimeout', 'Date'], now: 1_000_000 });
  const seen = { status: [], changed: 0 };
  const indexer = new SessionIndexer({
    projectsDir: '/projects',
    onStatus: (text, state) => seen.status.push([text, state]),
    onChanged: () => {
      seen.changed++;
    },
    onError: () => {},
  });
  t.after(async () => {
    workerThreads.Worker = real;
    await indexer.close();
  });
  const send = (message) => indexer.worker.emit('message', message);
  return { indexer, seen, send, tick: (ms) => t.mock.timers.tick(ms) };
}

/** Ends the first pass, and forgets what it said. */
function firstPass({ indexer, seen, send }) {
  void indexer.reconcile();
  send({ type: 'done', count: 0 });
  seen.status.length = 0;
  seen.changed = 0;
}

test('the refresh of a folder says nothing, and still has the lists read again', (t) => {
  const rig = setup(t);
  firstPass(rig);
  void rig.indexer.folder('a');
  rig.send({ type: 'progress', text: 'Indexing folders (1/1)…' });
  rig.tick(100);
  rig.send({ type: 'done', count: 1, changed: true });
  rig.tick(10_000);
  assert.deepEqual(rig.seen.status, []);
  assert.equal(rig.seen.changed, 1);
});

test('the first pass says what it reads and how it ended; the same pass later is routine', (t) => {
  const { indexer, seen, send } = setup(t);
  void indexer.reconcile();
  assert.deepEqual(seen.status, [], 'nothing to say before a folder has to be read');
  send({ type: 'progress', text: 'Indexing folders (1/9)…' });
  send({ type: 'done', count: 12, changed: true });
  const told = [
    ['Indexing folders (1/9)…', 'active'],
    ['Indexed 12 sessions', 'done'],
  ];
  assert.deepEqual(seen.status, told);
  void indexer.reconcile();
  send({ type: 'progress', text: 'Indexing folders (2/9)…' });
  send({ type: 'done', count: 3, changed: true });
  assert.deepEqual(seen.status, told);
});

test('a job that takes two seconds says what it was doing, then every step and its end', (t) => {
  const rig = setup(t);
  firstPass(rig);
  void rig.indexer.folder('big');
  rig.send({ type: 'progress', text: 'Indexing folders (1/2)…' });
  rig.tick(1999);
  assert.deepEqual(rig.seen.status, []);
  rig.tick(1);
  assert.deepEqual(rig.seen.status, [['Indexing folders (1/2)…', 'active']]);
  rig.send({ type: 'progress', text: 'Indexing folders (2/2)…' });
  rig.send({ type: 'done', count: 1, changed: true });
  assert.deepEqual(rig.seen.status.slice(1), [
    ['Indexing folders (2/2)…', 'active'],
    ['Indexed 1 session', 'done'],
  ]);
});

test('a long job that reports no step stays quiet to its end', (t) => {
  const rig = setup(t);
  firstPass(rig);
  void rig.indexer.maintain({ kind: 'anything' });
  rig.tick(5000);
  rig.send({ type: 'done', count: 0, maintained: {} });
  assert.deepEqual(rig.seen.status, []);
});

test('a failure is always told, and stays until a job goes well half a minute later', (t) => {
  const rig = setup(t);
  firstPass(rig);
  const refresh = (result) => {
    void rig.indexer.folder('a');
    rig.send({ type: 'done', count: 1, changed: true, ...result });
  };
  refresh({ error: 'the database is locked' });
  const failure = ['Indexing failed: the database is locked', 'error'];
  assert.deepEqual(rig.seen.status, [failure]);
  rig.tick(29_999);
  refresh();
  assert.deepEqual(rig.seen.status, [failure], 'the refresh right after it does not cover it');
  rig.tick(1);
  assert.deepEqual(rig.seen.status, [failure], 'time alone does not clear it');
  refresh();
  assert.deepEqual(rig.seen.status, [failure, ['', 'done']]);
  refresh();
  assert.equal(rig.seen.status.length, 2, 'cleared once');
});

test('a pass that tells its end takes the place of a failure', (t) => {
  const { indexer, seen, send, tick } = setup(t);
  void indexer.populate();
  send({ type: 'done', error: 'boom' });
  void indexer.populate();
  send({ type: 'done', count: 2 });
  assert.deepEqual(seen.status.at(-1), ['Indexed 2 sessions', 'done']);
  const { length } = seen.status;
  tick(60_000);
  void indexer.folder('a');
  send({ type: 'done', count: 1, changed: true });
  assert.equal(seen.status.length, length, 'there is no failure left to clear');
});
