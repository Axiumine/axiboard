// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A database in memory for a store that takes one (src/main/notification-center.ts):
// Node's own SQLite behind the part of better-sqlite3 the store uses, which is
// built for Electron and does not load in the tests. test/notification-db.test.js
// runs the store on the real one.
const { DatabaseSync } = require('node:sqlite');

function memoryDatabase() {
  const db = new DatabaseSync(':memory:', { allowUnknownNamedParameters: true });
  return {
    exec: sql => db.exec(sql),
    prepare: sql => db.prepare(sql),
    transaction: fn => (...args) => {
      db.exec('BEGIN');
      try {
        const result = fn(...args);
        db.exec('COMMIT');
        return result;
      } catch (err) {
        db.exec('ROLLBACK');
        throw err;
      }
    },
  };
}

module.exports = { memoryDatabase };
