// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The checks that did not start a conditional task are kept, with their reason.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { DatabaseSync } = require('node:sqlite');

const { createCheckStore } = require(srcPaths.file('schedules/check-store'));

function storeWithTask() {
  const database = new DatabaseSync(':memory:');
  database.exec('CREATE TABLE schedules (id TEXT PRIMARY KEY, lastRunAt TEXT, lastSessionId TEXT)');
  database.exec("INSERT INTO schedules (id) VALUES ('a'), ('b')");
  const store = createCheckStore(database);
  const condition = { commits: true, checks: false, pulls: false, command: null };
  store.saveCondition('a', condition);
  store.saveCondition('b', condition);
  return { database, store, condition };
}

const at = (minute) => `2026-01-01T10:${String(minute).padStart(2, '0')}:00.000Z`;

test('the latest first, and checks in a row that say the same as one', () => {
  const { store } = storeWithTask();
  assert.equal('skips' in store.get('a'), false);
  store.skip('a', at(1), 'nothing new');
  store.skip('a', at(2), 'nothing new');
  store.skip('b', at(2), 'nothing new');
  store.skip('a', at(3), 'the last run has not finished');
  store.skip('a', at(4), 'nothing new');
  assert.deepEqual(store.get('a').skips, [
    { at: at(4), text: 'nothing new', times: 1 },
    { at: at(3), text: 'the last run has not finished', times: 1 },
    { at: at(2), text: 'nothing new', times: 2 },
  ]);
  assert.equal(store.get('b').skips.length, 1);
});

test('only the last 20 are kept, and none after the condition or the task goes', () => {
  const { database, store, condition } = storeWithTask();
  for (let n = 0; n < 25; n++) store.skip('a', at(n), `reason ${n}`);
  assert.equal(store.get('a').skips.length, 20);
  assert.equal(store.get('a').skips.at(-1).text, 'reason 5');
  store.saveCondition('a', condition);
  assert.equal(store.get('a').skips.length, 20, 'the same condition saved again');
  store.saveCondition('a', { ...condition, pulls: true });
  assert.equal(store.get('a').skips, undefined);
  store.skip('b', at(1), 'nothing new');
  database.exec("DELETE FROM schedules WHERE id = 'b'");
  assert.equal(database.prepare('SELECT COUNT(*) AS n FROM schedule_skips').get().n, 0);
});
