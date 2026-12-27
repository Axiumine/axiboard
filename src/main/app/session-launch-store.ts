// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the launches of session-launches.ts survive a restart of the app: a table of the database, one row per
// session, oldest first. It holds the first prompt the user wrote, so it stays on this computer: nothing here is sent
// to a phone or written to a log (an error is logged without the row). A database from before has no table: it is
// made when the app starts, as the installers' (installers/store.ts), and an older app ignores it. A table of the
// first app that kept launches has no engine column: it is added, and its rows have no engine (null).
import type Database from 'better-sqlite3';
import { isList, isObject, messageIn } from '../../common/unknown-values';

type Options = Record<string, unknown>;

/** Where the process of a session ran when it was started: in herdr-core, which keeps it past the app, or inside the app, which ends it. */
export type LaunchEngine = 'hc' | 'inside';

/** What session-launches.ts keeps its launches in. */
export interface LaunchStore {
  /** Every launch, the oldest first; the engine is null for a row written before it was kept. */
  load(): Array<[string, Options | null, LaunchEngine | null]>;
  save(sessionId: string, options: Options | null, engine: LaunchEngine | null): void;
  remove(sessionId: string): void;
}

interface Log {
  error(...args: unknown[]): void;
}

const SCHEMA = 'CREATE TABLE IF NOT EXISTS session_launches (sessionId TEXT PRIMARY KEY, options TEXT)';
// The column is not in SCHEMA: a table made by the first app that kept launches has none, and this adds it to every one (it fails where it is).
const ENGINE_COLUMN = 'ALTER TABLE session_launches ADD COLUMN engine TEXT';

/** The options of a row, or undefined for text that is not a launch (the row is then dropped). */
function optionsOf(text: string | null): Options | null | undefined {
  if (text === null) return null;
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) && !isList(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

/** The launches in `db`, whose table it makes when it is not there. A failed read or write is logged and the session goes on. */
export function createLaunchStore(db: Database.Database, log: Log): LaunchStore {
  db.exec(SCHEMA);
  try {
    db.exec(ENGINE_COLUMN);
  } catch {
    /* the table has the column */
  }
  const rows = db.prepare<[], { sessionId: string; options: string | null; engine: string | null }>('SELECT sessionId, options, engine FROM session_launches ORDER BY rowid');
  // A row written again is the newest: its rowid is new.
  const put = db.prepare<[string, string | null, string | null]>('INSERT OR REPLACE INTO session_launches (sessionId, options, engine) VALUES (?, ?, ?)');
  const drop = db.prepare<[string]>('DELETE FROM session_launches WHERE sessionId = ?');
  const attempt = (what: string, run: () => void): void => {
    try {
      run();
    } catch (err) {
      log.error(`[session-launches] could not ${what}`, messageIn(err));
    }
  };
  return {
    load() {
      try {
        return rows.all().flatMap(({ sessionId, options, engine }) => {
          const parsed = optionsOf(options);
          if (parsed !== undefined) return [[sessionId, parsed, engine === 'hc' || engine === 'inside' ? engine : null] as [string, Options | null, LaunchEngine | null]];
          attempt('drop one', () => {
            drop.run(sessionId);
          }); // a row that is no launch is of no use
          return [];
        });
      } catch (err) {
        log.error('[session-launches] could not read them', messageIn(err));
        return [];
      }
    },
    save: (sessionId, options, engine) =>
      attempt('save one', () => {
        put.run(sessionId, options ? JSON.stringify(options) : null, engine);
      }),
    remove: (sessionId) =>
      attempt('drop one', () => {
        drop.run(sessionId);
      }),
  };
}
