// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The times the Overview counts from, in the database, the same for every window and phone: when the user last saw each
// project, and when each session last finished a turn or asked something. Nothing is written when nothing changes.
import type Database from 'better-sqlite3';
import type { AskedKind } from './asked-kind';

const VISITS = `
  CREATE TABLE IF NOT EXISTS project_visits (
    projectId TEXT PRIMARY KEY,
    sinceAt TEXT,
    lastSeenAt TEXT NOT NULL
  );`;

// `isAsking`: the question of `askedAt` had no answer yet when the app last heard of it. It is kept because a restart
// hears an open question again, and that one is not new.
const MARKS = `
  CREATE TABLE IF NOT EXISTS session_marks (
    sessionId TEXT PRIMARY KEY,
    finishedAt TEXT,
    askedAt TEXT,
    askedKind TEXT,
    isAsking INTEGER NOT NULL DEFAULT 0
  );`;

const MINUTE = 60_000;
/** Away for longer than this, and the next look at the project is a new visit. */
const AWAY_MS = 30 * MINUTE;
/** While a project stays in view, its time is written this often at most. */
const SEEN_EVERY_MS = MINUTE;
/** A clock that goes back by more than this was wrong until then; by less it is only set right, as it is all the time. */
const CLOCK_MS = 5 * MINUTE;
/** How long the marks of a session that is in no list any more are kept. */
const KEPT_MS = 30 * 24 * 60 * MINUTE;

/** The hub hears this, with the session's id, each time a mark changes. The windows and the phones do not: it is for the readers. */
export const MARKS_CHANGED = 'session-marks-changed';
/** The same, with the project's id, when the user is back after some time: what is new counts from another time. */
export const VISIT_STARTED = 'project-visit-started';

const textOf = (time: number): string => new Date(time).toISOString();

export class Visits {
  readonly #db: Database.Database;
  readonly #now: () => number;
  readonly #started: (projectId: string) => void;

  /** `started` is called when a visit that is not the first of a project starts. */
  constructor(database: Database.Database, { now = Date.now, started = () => undefined }: { now?: () => number; started?: (projectId: string) => void } = {}) {
    this.#db = database;
    this.#now = now;
    this.#started = started;
    database.exec(VISITS);
  }

  /**
   * A project is in view on some device, or was just left there. `sinceAt` is the end of the visit before this one, null
   * during the first. Only being in view starts a visit, also when it was in view all along on a computer that slept.
   */
  see(projectId: string, inView: boolean, now: number = this.#now()): { sinceAt: string | null } {
    const row = this.#get(projectId);
    if (!row) return this.#save(projectId, null, now);
    const away = now - Date.parse(row.lastSeenAt);
    if (away < -CLOCK_MS) return this.#setBack(projectId, row.sinceAt, now);
    // A little below zero when the clock was set right: the later time stays.
    if (away < (inView ? SEEN_EVERY_MS : 1)) return { sinceAt: row.sinceAt };
    if (!inView || away <= AWAY_MS) return this.#save(projectId, row.sinceAt, now);
    const saved = this.#save(projectId, row.lastSeenAt, now);
    this.#started(projectId);
    return saved;
  }

  /** The clock was ahead: with the times it gave no visit would start until they come. */
  #setBack(projectId: string, sinceAt: string | null, now: number): { sinceAt: string | null } {
    const isToCome = sinceAt !== null && Date.parse(sinceAt) > now;
    const saved = this.#save(projectId, isToCome ? textOf(now) : sinceAt, now);
    if (isToCome) this.#started(projectId);
    return saved;
  }

  /** The end of the visit before this one; null during the first. */
  of(projectId: string): number | null {
    const sinceAt = this.#get(projectId)?.sinceAt;
    return sinceAt ? Date.parse(sinceAt) : null;
  }

  /** What goes with a project that is deleted. */
  forget(projectId: string): void {
    this.#db.prepare<[string]>('DELETE FROM project_visits WHERE projectId = ?').run(projectId);
  }

  #get(projectId: string): { sinceAt: string | null; lastSeenAt: string } | undefined {
    return this.#db.prepare<[string], { sinceAt: string | null; lastSeenAt: string }>('SELECT sinceAt, lastSeenAt FROM project_visits WHERE projectId = ?').get(projectId);
  }

  #save(projectId: string, sinceAt: string | null, seenAt: number): { sinceAt: string | null } {
    this.#db.prepare<[string, string | null, string]>('INSERT OR REPLACE INTO project_visits (projectId, sinceAt, lastSeenAt) VALUES (?, ?, ?)').run(projectId, sinceAt, textOf(seenAt));
    return { sinceAt };
  }
}

export interface SessionMark {
  finishedAt: string | null;
  /** When it last asked something, answered since or not. */
  askedAt: string | null;
  /** What that was; null when it cannot be told. */
  askedKind: AskedKind | null;
  /** It had no answer yet when the app last heard of it. A session with no terminal waits for nothing, whatever this says. */
  isAsking: boolean;
}

interface MarkRow extends Omit<SessionMark, 'isAsking'> {
  sessionId: string;
  isAsking: number;
}

interface Asked {
  kind?: AskedKind | null;
  /** When its terminal was opened: a question from before is another one. */
  openedAt?: number;
  /** It is not the question that was open: that one had its answer, though nothing said so. */
  isAnother?: boolean;
  /** When it was heard: now, when that is left out. */
  at?: number;
}

const COLUMNS = 'sessionId, finishedAt, askedAt, askedKind, isAsking';

/** When the open question was asked, if what is heard now can be about it; null for a new one. */
function openSince(row: MarkRow | undefined, { kind, openedAt, isAnother }: Required<Asked>): string | null {
  if (isAnother || !row?.isAsking || row.askedAt === null || Date.parse(row.askedAt) < openedAt) return null;
  // Two kinds are two questions.
  return kind !== null && row.askedKind !== null && row.askedKind !== kind ? null : row.askedAt;
}

/** Each method that writes says whether it did. */
export class SessionMarks {
  readonly #db: Database.Database;
  readonly #now: () => number;

  constructor(database: Database.Database, { now = Date.now }: { now?: () => number } = {}) {
    this.#db = database;
    this.#now = now;
    database.exec(MARKS);
  }

  /** The marks of these sessions; one that has none is left out. */
  of(sessionIds: ReadonlySet<string>): Map<string, SessionMark> {
    // The ids go in one value: a statement with a place for each has a limit.
    const rows = this.#db.prepare<[string], MarkRow>(`SELECT ${COLUMNS} FROM session_marks WHERE sessionId IN (SELECT value FROM json_each(?))`).all(JSON.stringify([...sessionIds]));
    return new Map(rows.map(({ sessionId, isAsking, ...mark }) => [sessionId, { ...mark, isAsking: isAsking === 1 }]));
  }

  finished(sessionId: string, at: number = this.#now()): boolean {
    const finishedAt = textOf(at);
    if (this.#get(sessionId)?.finishedAt === finishedAt) return false;
    this.#db.prepare<[string, string]>('INSERT INTO session_marks (sessionId, finishedAt) VALUES (?, ?) ON CONFLICT(sessionId) DO UPDATE SET finishedAt = excluded.finishedAt').run(sessionId, finishedAt);
    return true;
  }

  /** It waits for the user. The question that is open already keeps its time, and takes its kind when that comes later. */
  asked(sessionId: string, asked: Asked = {}): boolean {
    const question: Required<Asked> = { kind: null, openedAt: 0, isAnother: false, at: this.#now(), ...asked };
    const { kind, at } = question;
    const row = this.#get(sessionId);
    const since = openSince(row, question);
    if (since !== null && (kind === null || kind === row?.askedKind)) return false;
    this.#ask(sessionId, since ?? textOf(at), kind);
    return true;
  }

  /** What it asked is answered, or dropped. */
  answered(sessionId: string): boolean {
    if (!this.#get(sessionId)?.isAsking) return false;
    this.#db.prepare<[string]>('UPDATE session_marks SET isAsking = 0 WHERE sessionId = ?').run(sessionId);
    return true;
  }

  /**
   * A live session has another id now. Its marks go with it; but when the old id stays in the lists, as a conversation of
   * its own (`isListed`), only the open question does: it is asked where the terminal goes on.
   */
  rekey(oldId: string, newId: string, isListed: boolean): boolean {
    const row = this.#get(oldId);
    if (!row || oldId === newId || (isListed && !row.isAsking)) return false;
    if (!isListed) {
      this.#db.prepare<[string, string]>('UPDATE OR REPLACE session_marks SET sessionId = ? WHERE sessionId = ?').run(newId, oldId);
      return true;
    }
    this.#db
      .transaction(() => {
        this.answered(oldId);
        this.#ask(newId, row.askedAt, row.askedKind);
      })
      .immediate(); // it reads before it writes
    return true;
  }

  /** What goes with sessions that are deleted. */
  forget(sessionIds: readonly string[]): void {
    this.#db.prepare<[string]>('DELETE FROM session_marks WHERE sessionId IN (SELECT value FROM json_each(?))').run(JSON.stringify(sessionIds));
  }

  /**
   * The old marks of the sessions that are in no list: the CLI deleted their transcript, or they never had one. Not the
   * recent ones, and none while the lists are empty: an update empties them, and makes them again.
   */
  sweep(): void {
    this.#db
      .prepare<[string]>(
        `
      DELETE FROM session_marks WHERE MAX(COALESCE(finishedAt, ''), COALESCE(askedAt, '')) < ?
        AND EXISTS (SELECT 1 FROM session_cache)
        AND NOT EXISTS (SELECT 1 FROM session_cache c WHERE c.sessionId = session_marks.sessionId)`,
      )
      .run(textOf(this.#now() - KEPT_MS));
  }

  #get(sessionId: string): MarkRow | undefined {
    return this.#db.prepare<[string], MarkRow>(`SELECT ${COLUMNS} FROM session_marks WHERE sessionId = ?`).get(sessionId);
  }

  #ask(sessionId: string, askedAt: string | null, kind: AskedKind | null): void {
    this.#db
      .prepare<[string, string | null, string | null]>(
        `
      INSERT INTO session_marks (sessionId, askedAt, askedKind, isAsking) VALUES (?, ?, ?, 1)
      ON CONFLICT(sessionId) DO UPDATE SET askedAt = excluded.askedAt, askedKind = excluded.askedKind, isAsking = 1`,
      )
      .run(sessionId, askedAt, kind);
  }
}
