// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the launches of session-launches.ts survive a restart of the app: a table of the database, one row per
// session, oldest first. It holds the first prompt the user wrote, so it stays on this computer: nothing here is sent
// to a phone or written to a log (an error is logged without the row). A database from before has no table: it is
// made when the app starts, as the installers' (installers/store.ts), and an older app ignores it.
import type Database from 'better-sqlite3';

type Options = Record<string, unknown>;

/** What session-launches.ts keeps its launches in. */
export interface LaunchStore {
  /** Every launch, the oldest first. */
  load(): Array<[string, Options | null]>;
  save(sessionId: string, options: Options | null): void;
  remove(sessionId: string): void;
}

interface Log {
  error(...args: unknown[]): void;
}

const SCHEMA = 'CREATE TABLE IF NOT EXISTS session_launches (sessionId TEXT PRIMARY KEY, options TEXT)';

/** The options of a row, or undefined for text that is not a launch (the row is then dropped). */
function optionsOf(text: string | null): Options | null | undefined {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return parsed && typeof parsed === 'object' && !Array.isArray(parsed) ? parsed as Options : undefined;
  } catch { return undefined; }
}

/** The launches in `db`, whose table it makes when it is not there. A failed read or write is logged and the session goes on. */
export function createLaunchStore(db: Database.Database, log: Log): LaunchStore {
  db.exec(SCHEMA);
  const rows = db.prepare<[], { sessionId: string; options: string | null }>('SELECT sessionId, options FROM session_launches ORDER BY rowid');
  // A row written again is the newest: its rowid is new.
  const put = db.prepare<[string, string | null]>('INSERT OR REPLACE INTO session_launches (sessionId, options) VALUES (?, ?)');
  const drop = db.prepare<[string]>('DELETE FROM session_launches WHERE sessionId = ?');
  const attempt = (what: string, run: () => void): void => {
    try { run(); } catch (err) { log.error(`[session-launches] could not ${what}`, (err as Error).message); }
  };
  return {
    load() {
      try {
        return rows.all().flatMap(({ sessionId, options }) => {
          const parsed = optionsOf(options);
          if (parsed !== undefined) return [[sessionId, parsed] as [string, Options | null]];
          attempt('drop one', () => { drop.run(sessionId); }); // a row that is no launch is of no use
          return [];
        });
      } catch (err) {
        log.error('[session-launches] could not read them', (err as Error).message);
        return [];
      }
    },
    save: (sessionId, options) => attempt('save one', () => { put.run(sessionId, options ? JSON.stringify(options) : null); }),
    remove: sessionId => attempt('drop one', () => { drop.run(sessionId); }),
  };
}
