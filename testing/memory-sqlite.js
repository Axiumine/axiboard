// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A database in memory for a store that takes one (src/main/notification-center.ts):
// Node's own SQLite behind the part of better-sqlite3 the store uses, which is
// built for Electron and does not load in the tests. test/notification-db.test.js
// runs the store on the real one.
const { DatabaseSync } = require('node:sqlite');

/**
 * The stand-in passes for better-sqlite3's Database: it has the part of it the stores call, not the whole.
 * @returns {value is import('better-sqlite3').Database}
 */
const standsIn = (/** @type {unknown} */ value) => !!value && typeof value === 'object' && 'exec' in value && 'prepare' in value && 'transaction' in value;

/** `fn` as a transaction that begins with `begin`; one inside another is a savepoint, as better-sqlite3 has it. */
function transactionOf(/** @type {DatabaseSync} */ db, /** @type {string} */ begin, /** @type {(...args: unknown[]) => unknown} */ fn) {
  return (/** @type {unknown[]} */ ...args) => {
    const [start, commit, undo] = db.isTransaction ? ['SAVEPOINT inner_one', 'RELEASE inner_one', 'ROLLBACK TO inner_one; RELEASE inner_one'] : [begin, 'COMMIT', 'ROLLBACK'];
    db.exec(start);
    try {
      const result = fn(...args);
      db.exec(commit);
      return result;
    } catch (err) {
      db.exec(undo);
      throw err;
    }
  };
}

/** In memory; a `file` is for a test that opens a second connection to it. */
function memoryDatabase(file = ':memory:') {
  const db = new DatabaseSync(file, { allowUnknownNamedParameters: true });
  const memory = {
    close: () => db.close(),
    exec: (/** @type {string} */ sql) => db.exec(sql),
    prepare: (/** @type {string} */ sql) => db.prepare(sql),
    transaction: (/** @type {(...args: unknown[]) => unknown} */ fn) => Object.assign(transactionOf(db, 'BEGIN', fn), { immediate: transactionOf(db, 'BEGIN IMMEDIATE', fn) }),
  };
  if (!standsIn(memory)) throw new TypeError('the stand-in lacks a part of the database');
  return memory;
}

module.exports = { memoryDatabase };
