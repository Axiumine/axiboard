// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Opening the database, and changing its schema (db.ts). The file holds the
// plans, the projects and the names of the sessions as well as the cache: it is
// never deleted, moved or made again from here. A file that cannot be opened,
// or a change that cannot be made, stops the start with a message that says
// which file, what SQLite said, that nothing was touched and what can be done
// (crash-guard.ts shows it, and the log gets the same text).
import Database from 'better-sqlite3';
import { StartupProblem } from './app/crash-guard';

type Open = (file: string) => Database.Database;

const DAMAGED = /^SQLITE_(NOTADB|CORRUPT)/;
const IN_USE = /^SQLITE_(BUSY|LOCKED)/;

function advice(file: string, code: string): string {
  if (DAMAGED.test(code)) {
    return `The file looks damaged. To start again, quit Axiboard, move ${file} and the -wal and -shm files beside it to another folder, and open Axiboard: it then makes a new, empty database. Keep the moved files: a damaged database can often still be read or repaired with a SQLite tool.`;
  }
  if (IN_USE.test(code)) {
    return 'Another copy of Axiboard, or another program, may be using the file. Quit it, and open Axiboard again.';
  }
  return 'Check that the folder and the file can be written by your user, that the disk is not full and not read-only, and open Axiboard again.';
}

/** What a user needs when SQLite refused: the file, what it said, that nothing was touched, and what to try. */
export function explainDatabaseProblem(headline: string, file: string, err: unknown): string {
  const { code } = (err ?? {}) as { code?: unknown };
  const said = err instanceof Error ? err.message : String(err);
  return `${headline}\n\nFile: ${file}\nSQLite says: ${said}\n\nNothing was deleted or changed. The database holds your plans, so Axiboard never removes or replaces it by itself.\n\n${advice(file, typeof code === 'string' ? code : '')}`;
}

/**
 * Opens (and creates, if there is none) the database at `file`, in WAL mode. The first read goes through the schema:
 * a file that is not a database, or a damaged one, passes the open itself and fails there. Never touches the file
 * beyond that.
 */
export function openDatabase(file: string, open: Open = (path) => new Database(path)): Database.Database {
  let db: Database.Database | undefined;
  try {
    db = open(file);
    // Before the first lock is asked for, so that a file another process holds is waited for.
    db.pragma('busy_timeout = 5000');
    db.pragma('journal_mode = WAL');
    db.prepare('SELECT count(*) FROM sqlite_master').get();
    return db;
  } catch (err) {
    try {
      db?.close();
    } catch {
      /* it did not open */
    }
    throw new StartupProblem(explainDatabaseProblem('Axiboard could not open its database.', file, err), err);
  }
}

/**
 * Runs the migrations from `from` on, in order. Each one and the version that says it ran are one transaction: one
 * that fails is undone whole, so the file is as it was and the next start tries again.
 */
export function migrate(db: Database.Database, file: string, migrations: ReadonlyArray<(db: Database.Database) => void>, from: number): void {
  const setVersion = db.prepare<[string]>("INSERT OR REPLACE INTO settings (key, value) VALUES ('db_version', ?)");
  for (const [offset, run] of migrations.slice(from).entries()) {
    const version = from + offset + 1;
    try {
      db.transaction(() => {
        run(db);
        setVersion.run(JSON.stringify(version));
      }).immediate();
    } catch (err) {
      throw new StartupProblem(explainDatabaseProblem('Axiboard could not bring its database up to date.', file, err), err);
    }
  }
}
