// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The launches of new sessions in the database (src/main/app/session-launch-store.ts): the table is made when it is not
// there, a row is a session's launch with the engine of its process, the newest last, a table of the first app that kept
// launches (no engine) opens too, and a row or a database that fails costs a log line and no more.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const paths = require('../testing/paths');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createLaunchStore } = require(paths.file('src/main/app/session-launch-store.ts'));

const logged = [];
const log = { error: (...args) => logged.push(args.map(String).join(' ')) };

test('a database from before has no table: it is made, empty, and an older database is not changed otherwise', () => {
  const db = memoryDatabase();
  db.exec('CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, name TEXT)');
  db.prepare('INSERT INTO session_meta (sessionId, name) VALUES (?, ?)').run('old', 'Kept');
  const store = createLaunchStore(db, log);
  assert.deepEqual(store.load(), []);
  assert.deepEqual(
    db
      .prepare('SELECT sessionId, name FROM session_meta')
      .all()
      .map((r) => ({ ...r })),
    [{ sessionId: 'old', name: 'Kept' }],
  );
  // Opened again, the table is there: nothing is lost.
  store.save('a', { initialPrompt: 'go' }, 'hc');
  assert.deepEqual(createLaunchStore(db, log).load(), [['a', { initialPrompt: 'go' }, 'hc']]);
});

test('the table of the first app that kept launches has no engine: it is added, and its rows are read with none', () => {
  const db = memoryDatabase();
  db.exec('CREATE TABLE session_launches (sessionId TEXT PRIMARY KEY, options TEXT)');
  db.prepare('INSERT INTO session_launches (sessionId, options) VALUES (?, ?)').run('before', '{"initialPrompt":"go"}');
  const store = createLaunchStore(db, log);
  assert.deepEqual(store.load(), [['before', { initialPrompt: 'go' }, null]]);
  store.save('after', null, 'inside');
  store.save('before', { initialPrompt: 'go' }, 'hc');
  assert.deepEqual(createLaunchStore(db, log).load(), [
    ['after', null, 'inside'],
    ['before', { initialPrompt: 'go' }, 'hc'],
  ]);
});

test('an engine that is none of the two is read as not known', () => {
  const db = memoryDatabase();
  const store = createLaunchStore(db, log);
  db.prepare('INSERT INTO session_launches (sessionId, options, engine) VALUES (?, ?, ?)').run('odd', null, 'tmux');
  assert.deepEqual(store.load(), [['odd', null, null]]);
});

test('a launch is saved whole, one with no options as none, and one saved again is the newest', () => {
  const store = createLaunchStore(memoryDatabase(), log);
  const options = { initialPrompt: 'line one\nline two "quoted"', forkFrom: 'src', worktree: true, planItem: { itemText: 'x' } };
  store.save('a', options, 'hc');
  store.save('b', null, 'inside');
  store.save('c', { model: 'opus' }, null);
  assert.deepEqual(store.load(), [
    ['a', options, 'hc'],
    ['b', null, 'inside'],
    ['c', { model: 'opus' }, null],
  ]);
  store.save('a', { model: 'sonnet' }, 'inside');
  assert.deepEqual(
    store.load().map(([id]) => id),
    ['b', 'c', 'a'],
  );
  store.remove('b');
  store.remove('nobody');
  assert.deepEqual(store.load(), [
    ['c', { model: 'opus' }, null],
    ['a', { model: 'sonnet' }, 'inside'],
  ]);
});

test('a row that is not a launch is dropped, and the others are read', () => {
  const db = memoryDatabase();
  const store = createLaunchStore(db, log);
  const put = db.prepare('INSERT INTO session_launches (sessionId, options) VALUES (?, ?)');
  put.run('cut', '{"initialPrompt": "go');
  put.run('number', '5');
  put.run('list', '[1]');
  put.run('null', 'null');
  put.run('good', '{"model":"opus"}');
  assert.deepEqual(store.load(), [['good', { model: 'opus' }, null]]);
  assert.deepEqual(
    db
      .prepare('SELECT sessionId FROM session_launches')
      .all()
      .map((r) => r.sessionId),
    ['good'],
    'the others are gone from the table',
  );
});

test('a database that fails is logged, without the launch, and the session starts as it would', () => {
  logged.length = 0;
  const broken = {
    exec: () => {},
    prepare: () => ({
      all: () => {
        throw new Error('disk I/O error');
      },
      run: () => {
        throw new Error('database is locked');
      },
    }),
  };
  const store = createLaunchStore(broken, log);
  assert.deepEqual(store.load(), []);
  store.save('a', { initialPrompt: 'my secret first prompt' }, 'hc');
  store.remove('a');
  assert.deepEqual(logged, ['[session-launches] could not read them disk I/O error', '[session-launches] could not save one database is locked', '[session-launches] could not drop one database is locked']);
  assert.equal(logged.join('').includes('secret'), false);
});
