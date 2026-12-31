// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The skipped starts of a task that should have run and could not (src/main/schedules/check-store.ts), in a database
// made before they were told apart.
const paths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { memoryDatabase } = require('../testing/memory-sqlite');

const { createScheduleTables } = require(paths.file('src/main/db-schema-projects.ts'));
const { createCheckStore } = require(paths.file('src/main/schedules/check-store.ts'));

test('a table of skipped starts made before gets the column, and its rows are not counted as held', () => {
  const database = memoryDatabase();
  createScheduleTables(database);
  database.exec('CREATE TABLE schedule_skips (scheduleId TEXT NOT NULL, at TEXT NOT NULL, text TEXT NOT NULL, times INTEGER NOT NULL DEFAULT 1)');
  database.prepare("INSERT INTO schedule_skips (scheduleId, at, text) VALUES ('t', 'before', 'nothing new')").run();
  const store = createCheckStore(database);
  store.skip('t', 'now', 'quota', true);
  createCheckStore(database).skip('t', 'later', 'no news');
  assert.deepEqual(store.get('t'), {
    condition: null,
    lastCheck: null,
    skips: [
      { at: 'later', text: 'no news', times: 1 },
      { at: 'now', text: 'quota', times: 1, held: true },
      { at: 'before', text: 'nothing new', times: 1 },
    ],
  });
});
