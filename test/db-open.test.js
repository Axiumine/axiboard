// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/db-open.ts: a database that cannot be opened stops the start with a message that says which file, what
// SQLite said, that nothing was touched and what to do (and the file is left alone); a schema change is one
// transaction with its version, so a failed one leaves the file as it was.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const { explainDatabaseProblem, openDatabase } = require(srcPaths.file('src/main/db-open.ts'));
const { StartupProblem } = require(srcPaths.file('src/main/app/crash-guard.ts'));

const FILE = path.join(path.sep, 'data', 'axiboard.db');
const sqliteError = (code, message) => Object.assign(new Error(message), { code });

test('a damaged file is said to be damaged, and how to start again without losing it', () => {
  const text = explainDatabaseProblem('Axiboard could not open its database.', FILE, sqliteError('SQLITE_NOTADB', 'file is not a database'));
  assert.match(text, /^Axiboard could not open its database\.\n\nFile: .*axiboard\.db\nSQLite says: file is not a database\n\n/);
  assert.match(text, /Nothing was deleted or changed\. The database holds your plans/);
  assert.match(text, /looks damaged\. To start again, quit Axiboard, move .*axiboard\.db and the -wal and -shm files beside it to another folder/);
  assert.match(text, /Keep the moved files/);
  assert.match(explainDatabaseProblem('x', FILE, sqliteError('SQLITE_CORRUPT_VTAB', 'bad')), /looks damaged/);
});

test('a file that is in use says so, and any other refusal says what to check', () => {
  assert.match(explainDatabaseProblem('x', FILE, sqliteError('SQLITE_BUSY', 'database is locked')), /Another copy of Axiboard, or another program, may be using the file/);
  assert.match(explainDatabaseProblem('x', FILE, sqliteError('SQLITE_LOCKED', 'locked')), /Another copy of Axiboard/);
  for (const code of ['SQLITE_READONLY', 'SQLITE_CANTOPEN', 'SQLITE_IOERR_READ']) {
    assert.match(explainDatabaseProblem('x', FILE, sqliteError(code, 'no')), /can be written by your user, that the disk is not full and not read-only/);
  }
  const plain = explainDatabaseProblem('x', FILE, 'a string');
  assert.match(plain, /SQLite says: a string/);
  assert.match(plain, /can be written by your user/);
  assert.match(explainDatabaseProblem('x', FILE, null), /SQLite says: null/);
});

/** A database as far as openDatabase asks of it. */
function fakeDatabase({ pragmaFails = null, readFails = null, closeFails = false } = {}) {
  const calls = [];
  return {
    calls,
    pragma: (text) => {
      calls.push(text);
      if (pragmaFails && text.startsWith(pragmaFails.on)) {
        throw pragmaFails.error;
      }
    },
    prepare: (sql) => ({
      get: () => {
        calls.push(sql);
        if (readFails) {
          throw readFails;
        }
        return {};
      },
    }),
    close: () => {
      calls.push('close');
      if (closeFails) {
        throw new Error('already closed');
      }
    },
  };
}

test('a database is opened with its busy timeout first, then WAL, then a read through the schema', () => {
  const db = fakeDatabase();
  assert.equal(
    openDatabase(FILE, (file) => {
      assert.equal(file, FILE);
      return db;
    }),
    db,
  );
  assert.deepEqual(db.calls, ['busy_timeout = 5000', 'journal_mode = WAL', 'SELECT count(*) FROM sqlite_master']);
});

test('a refusal at any step is a problem written for the user, and the connection is closed', () => {
  const cases = [
    [fakeDatabase({ pragmaFails: { on: 'journal_mode', error: sqliteError('SQLITE_BUSY', 'database is locked') } }), /may be using the file/],
    [fakeDatabase({ readFails: sqliteError('SQLITE_NOTADB', 'file is not a database') }), /looks damaged/],
    [fakeDatabase({ readFails: sqliteError('SQLITE_CORRUPT', 'database disk image is malformed'), closeFails: true }), /looks damaged/],
  ];
  for (const [db, advice] of cases) {
    assert.throws(
      () => openDatabase(FILE, () => db),
      (err) => {
        assert.ok(err instanceof StartupProblem);
        assert.match(err.plain, advice);
        assert.match(err.plain, /^Axiboard could not open its database\./);
        assert.ok(err.cause instanceof Error);
        return true;
      },
    );
    assert.ok(db.calls.includes('close'));
  }
});

test('a file that cannot be opened at all has no connection to close', () => {
  assert.throws(
    () =>
      openDatabase(FILE, () => {
        throw sqliteError('SQLITE_CANTOPEN', 'unable to open database file');
      }),
    /unable to open database file/,
  );
});

const electronBin = require('electron');

/** Runs `code` under Electron as Node (better-sqlite3 is built for it), in a folder of its own. */
function inElectron(t, code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-open-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const script = `const assert = require('node:assert/strict'); const fs = require('node:fs'); const path = require('node:path');
    const dir = process.env.TEST_DIR; const { openDatabase, migrate } = require(${JSON.stringify(srcPaths.file('src/main/db-open.ts'))});
    ${code}`;
  const result = spawnSync(electronBin, ['-e', script], { cwd: path.join(__dirname, '..'), env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', TEST_DIR: dir }, encoding: 'utf8' });
  assert.equal(result.status, 0, result.stderr || result.stdout);
}

test('a file that is no database is refused with the message, and is left exactly as it was', (t) => {
  inElectron(
    t,
    `
    const file = path.join(dir, 'axiboard.db');
    const junk = Buffer.from('this is not a database, and it is long enough for SQLite to read a header from it'.repeat(80));
    fs.writeFileSync(file, junk);
    let problem;
    try { openDatabase(file); } catch (err) { problem = err; }
    assert.ok(problem, 'it threw');
    assert.equal(problem.name, 'StartupProblem');
    assert.ok(problem.plain.includes('File: ' + file), problem.plain);
    assert.match(problem.plain, /SQLite says: file is not a database/);
    assert.match(problem.plain, /looks damaged/);
    assert.deepEqual(fs.readFileSync(file), junk);
    assert.deepEqual(fs.readdirSync(dir), ['axiboard.db']);
  `,
  );
});

test('a good file opens in WAL mode, and a migration that fails is undone with its version, FTS tables too', (t) => {
  inElectron(
    t,
    `
    const file = path.join(dir, 'axiboard.db');
    const db = openDatabase(file);
    assert.equal(db.pragma('journal_mode', { simple: true }), 'wal');
    assert.equal(db.pragma('busy_timeout', { simple: true }), 5000);
    db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT); CREATE TABLE t (a); CREATE VIRTUAL TABLE f USING fts5(x)');
    const version = () => db.prepare("SELECT value FROM settings WHERE key = 'db_version'").get()?.value;
    const count = () => db.prepare('SELECT count(*) AS n FROM t').get().n;
    const exists = () => !!db.prepare("SELECT 1 FROM sqlite_master WHERE name = 'f'").get();
    const ran = [];
    const steps = (fail) => [
      () => { ran.push(0); },
      (d) => { ran.push(1); d.exec('INSERT INTO t VALUES (1)'); },
      (d) => { ran.push(2); d.exec('INSERT INTO t VALUES (2); DROP TABLE f'); if (fail) throw new Error('boom'); },
      (d) => { ran.push(3); d.exec('INSERT INTO t VALUES (3)'); },
    ];
    let problem;
    try { migrate(db, file, steps(true), 0); } catch (err) { problem = err; }
    assert.ok(problem, 'it threw');
    assert.equal(problem.name, 'StartupProblem');
    assert.match(problem.plain, /^Axiboard could not bring its database up to date\\./);
    assert.match(problem.plain, /SQLite says: boom/);
    assert.deepEqual(ran, [0, 1, 2]);
    assert.equal(version(), '2', 'the steps before it stay, with their version');
    assert.equal(count(), 1);
    assert.equal(exists(), true, 'the table it dropped is there');
    migrate(db, file, steps(false), 2);
    assert.equal(version(), '4');
    assert.equal(count(), 3);
    assert.equal(exists(), false);
    ran.length = 0;
    migrate(db, file, steps(false), 4);
    assert.deepEqual(ran, []);
    assert.equal(version(), '4');
    db.close();
  `,
  );
});
