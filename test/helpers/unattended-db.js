// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The database of the unattended work in memory, with its real tables, and a row of the night's queue.
const paths = require('../../testing/paths');
const { memoryDatabase } = require('../../testing/memory-sqlite');

const { createUnattendedTables } = require(paths.file('src/main/agents/unattended-tables.ts'));

function unattendedDatabase() {
  const db = memoryDatabase();
  db.exec('CREATE TABLE agent_profiles (id TEXT PRIMARY KEY)');
  createUnattendedTables(db);
  return db;
}

/** @returns {import('../../src/main/agents/night-store').NightItem} */
const nightItem = (/** @type {Partial<import('../../src/main/agents/night-store').NightItem>} */ more = {}) => ({
  ...{ id: 'n1', batchId: 'b1', projectId: 'shop', repository: '/work/shop', source: 'todo', text: 'Fix the cart', entryId: 't1', profileId: 'p1' },
  ...{ startAt: 1000, until: 10_000_000, parallel: 1, status: 'queued', sessionId: null, branch: null, detail: '', startedAt: null, endedAt: null },
  ...more,
});

module.exports = { unattendedDatabase, nightItem };
