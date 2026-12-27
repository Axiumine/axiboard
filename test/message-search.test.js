// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Search in messages" off the main thread (message-search.ts): what it asks the worker and does with its answers, over a
// fake worker, and the real worker (workers/search-messages.ts) on the app's database.
const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const { underElectron, file } = require('../testing/electron-db');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const workerThreads = require('node:worker_threads');

const { createMessageSearch } = require(srcPaths.file('message-search'));

class FakeWorker extends EventEmitter {
  static instances = [];
  constructor(script, options) {
    super();
    Object.assign(this, { script, options, posted: [], isHeld: true });
    FakeWorker.instances.push(this);
  }
  postMessage(message) {
    this.posted.push(message);
  }
  ref() {
    this.isHeld = true;
  }
  unref() {
    this.isHeld = false;
  }
}

function setup(t) {
  FakeWorker.instances = [];
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.after(() => {
    workerThreads.Worker = real;
  });
  return createMessageSearch(() => '/demo/axiboard.db');
}

test('one worker serves the searches, and does not keep the app running between them', async (t) => {
  const search = setup(t);
  const first = search.search('alpha', { which: 'first', n: 1 });
  const second = search.search('omega', { which: 'last' });
  const [worker, ...others] = FakeWorker.instances;
  assert.deepEqual(others, []);
  assert.deepEqual(worker.options, { workerData: { dbPath: '/demo/axiboard.db' } });
  assert.deepEqual(worker.posted, [
    { id: 1, query: 'alpha', options: { which: 'first', n: 1 } },
    { id: 2, query: 'omega', options: { which: 'last' } },
  ]);
  worker.emit('message', { id: 1, result: ['a'] });
  assert.equal(worker.isHeld, true, 'a search still waits');
  worker.emit('message', { id: 2, error: 'database is locked' });
  assert.deepEqual(await first, ['a']);
  await assert.rejects(second, /database is locked/);
  assert.equal(worker.isHeld, false);
  worker.emit('message', { id: 9, result: [] }); // nobody asked for it
});

test('a worker that fails or stops fails what waits for it, and the next search starts another', async (t) => {
  const search = setup(t);
  const first = search.search('alpha', {});
  FakeWorker.instances[0].emit('error', new Error('boom'));
  await assert.rejects(first, /boom/);
  const second = search.search('alpha', {});
  FakeWorker.instances[0].emit('exit', 1); // the old one, already given up
  FakeWorker.instances[1].emit('exit', 7);
  await assert.rejects(second, /stopped \(7\)/);
  assert.equal(FakeWorker.instances.length, 2);
});

test('the worker answers from the database what the main thread would', async () => {
  await assert.doesNotReject(
    underElectron(`
    const { createMessageSearch } = require(${file('message-search')});
    const { searchMessageWindows } = require(${file('message-windows')});
    const add = database.prepare('INSERT INTO session_cache (sessionId, folder, headTexts, tailTexts) VALUES (?, ?, ?, ?)');
    for (const [id, text] of [['indexed', 'The alpha question'], ['unindexed', 'another alpha'], ['other', 'nothing']]) add.run(id, 'f', JSON.stringify([text]), JSON.stringify([text]));
    db.upsertSearchEntries([{ id: 'indexed', type: 'session', folder: 'f', title: '', body: 'The alpha question' }, { id: 'other', type: 'session', folder: 'f', title: '', body: 'nothing' }]);
    let path = '/nowhere/axiboard.db';
    const search = createMessageSearch(() => database.name);
    for (const [query, which] of [['alpha', 'first'], ['question', 'last'], ['al', 'first'], ['zzz', 'first']]) {
      assert.deepEqual(await search.search(query, { which, n: 1 }), searchMessageWindows(query, { which, n: 1 }, db), query);
    }
    assert.deepEqual((await search.search('alpha', { which: 'first' })).sort(), ['indexed', 'unindexed']);
    await assert.rejects(createMessageSearch(() => path).search('alpha', {}), /unable to open|does not exist/i);
  `),
  );
});

test('the worker file cannot be run outside a worker thread', () => {
  assert.throws(() => require(srcPaths.file('src/workers/search-messages')), /must run in a worker thread/);
});
