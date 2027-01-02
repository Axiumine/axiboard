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
  terminate() {
    this.isEnded = true;
    this.emit('exit', 1);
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

const PLAIN = { matchCase: false, wholeWord: false, isRegex: false };
const settled = () => new Promise((resolve) => setImmediate(resolve));

test('find-sessions has a worker of its own and asks one thing at a time', async (t) => {
  const search = setup(t);
  void search.search('alpha', {});
  const first = search.find('one', PLAIN, 7);
  const second = search.find('two', { ...PLAIN, isRegex: true });
  await settled();
  const [windows, finder, ...others] = FakeWorker.instances;
  assert.deepEqual(others, []);
  assert.equal(windows.posted.length, 1);
  assert.deepEqual(finder.posted, [{ id: 1, find: { query: 'one', options: PLAIN } }]);
  finder.emit('message', { id: 1, result: ['a'] });
  assert.deepEqual(await first, ['a']);
  await settled();
  assert.deepEqual(finder.posted[1], { id: 2, find: { query: 'two', options: { ...PLAIN, isRegex: true } } });
  finder.emit('message', { id: 2, error: 'Not a valid regular expression' });
  await assert.rejects(second, /Not a valid/);
});

test('a window that types on leaves the search it had waiting; a device never loses its own', async (t) => {
  const search = setup(t);
  const running = search.find('o', PLAIN, 7);
  await settled();
  const old = search.find('on', PLAIN, 7);
  const device = search.find('on', PLAIN);
  const last = search.find('one', PLAIN, 7);
  const isReplaced = assert.rejects(old, /newer search/);
  const [finder] = FakeWorker.instances;
  for (const [id, ids] of [
    [1, ['a']],
    [2, ['b']],
    [3, ['c']],
  ]) {
    finder.emit('message', { id, result: ids });
    await settled();
  }
  assert.deepEqual([await running, await device, await last], [['a'], ['b'], ['c']]);
  await isReplaced;
  assert.deepEqual(
    finder.posted.map((posted) => posted.find.query),
    ['o', 'on', 'one'],
  );
});

test('a regular expression that never ends is stopped with its worker, and the next search has another', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const search = setup(t);
  const slow = search.find('(a+)+$', { ...PLAIN, isRegex: true });
  const next = search.find('b', PLAIN);
  await settled();
  const isStopped = assert.rejects(slow, /took too long/);
  t.mock.timers.tick(10_000);
  await isStopped;
  assert.equal(FakeWorker.instances[0].isEnded, true);
  await settled();
  FakeWorker.instances[1].emit('exit', 3);
  await assert.rejects(next, /stopped \(3\)/);
  // Its limit passes with no worker left to end.
  const gone = search.find('c', PLAIN);
  await settled();
  FakeWorker.instances[2].emit('message', { id: 3, result: [] });
  assert.deepEqual(await gone, []);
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
    const plain = { matchCase: false, wholeWord: false, isRegex: false };
    assert.deepEqual(await search.find('alpha', { ...plain, matchCase: true }), ['indexed']);
    assert.deepEqual(await search.find('Alpha', { ...plain, matchCase: true }), []);
    assert.deepEqual(await search.find('^the .+question$', { ...plain, isRegex: true }), ['indexed']);
    await assert.rejects(search.find('(', { ...plain, isRegex: true }), /Not a valid regular expression/);
    await assert.rejects(createMessageSearch(() => path).search('alpha', {}), /unable to open|does not exist/i);
  `),
  );
});

test('the worker file cannot be run outside a worker thread', () => {
  assert.throws(() => require(srcPaths.file('src/workers/search-messages')), /must run in a worker thread/);
});

test('a search whose worker has already stopped when its time is up ends nothing more', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const search = setup(t);
  const found = search.find('one', PLAIN);
  await settled();
  const [finder] = FakeWorker.instances;
  finder.emit('exit', 1);
  // Before the caller has heard of the stop: its time is up in the same turn.
  t.mock.timers.tick(10_000);
  await assert.rejects(found, /The message search stopped \(1\)/);
});
