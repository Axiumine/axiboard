// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions the user set aside until a date. Only the date and the reason
// are kept: nothing of the session changes, and one at work goes on.
import type Database from 'better-sqlite3';
import type { SetAside } from '../common/ipc/session-later-api';

// `isAsking`: it already waited for an answer when it was set aside, so that
// question does not bring it back; the next one does.
const SCHEMA = `
  CREATE TABLE IF NOT EXISTS session_later (
    sessionId TEXT PRIMARY KEY,
    until TEXT NOT NULL,
    note TEXT NOT NULL,
    isAsking INTEGER NOT NULL DEFAULT 0
  );`;

type LaterRow = SetAside & { sessionId: string };

export class SessionLater {
  readonly #db: Database.Database;

  constructor(database: Database.Database) {
    this.#db = database;
    database.exec(SCHEMA);
  }

  /** `until` is in the form of toISOString: dates are compared as text. */
  put(sessionId: string, { until, note }: SetAside, isAsking: boolean): void {
    this.#db
      .prepare<[string, string, string, number]>(
        `INSERT INTO session_later (sessionId, until, note, isAsking) VALUES (?, ?, ?, ?)
      ON CONFLICT(sessionId) DO UPDATE SET until = excluded.until, note = excluded.note, isAsking = excluded.isAsking`,
      )
      .run(sessionId, until, note, isAsking ? 1 : 0);
  }

  /** Whether it was set aside. */
  remove(sessionId: string): boolean {
    return this.#db.prepare<[string]>('DELETE FROM session_later WHERE sessionId = ?').run(sessionId).changes > 0;
  }

  /** It works again: what it asks from now on is new. */
  answered(sessionId: string): void {
    this.#db.prepare<[string]>('UPDATE session_later SET isAsking = 0 WHERE sessionId = ? AND isAsking = 1').run(sessionId);
  }

  /** Whether a question brings it back: it is set aside, and did not ask already. */
  isWokenByQuestion(sessionId: string): boolean {
    return this.#db.prepare<[string]>('SELECT 1 FROM session_later WHERE sessionId = ? AND isAsking = 0').get(sessionId) !== undefined;
  }

  /** Whether the session with a new id was set aside. */
  rekey(oldId: string, newId: string): boolean {
    return this.#db.prepare<[string, string]>('UPDATE OR REPLACE session_later SET sessionId = ? WHERE sessionId = ?').run(newId, oldId).changes > 0;
  }

  forget(sessionIds: readonly string[]): void {
    for (const id of sessionIds) this.remove(id);
  }

  /** Those whose date is still to come. */
  all(now: string): Record<string, SetAside> {
    const rows = this.#db.prepare<[string], LaterRow>('SELECT sessionId, until, note FROM session_later WHERE until > ?').all(now);
    return Object.fromEntries(rows.map(({ sessionId, until, note }) => [sessionId, { until, note }]));
  }

  /** Those whose date has come, taken away: each is given once. */
  takeDue(now: string): LaterRow[] {
    return this.#db.prepare<[string], LaterRow>('DELETE FROM session_later WHERE until <= ? RETURNING sessionId, until, note').all(now);
  }
}
