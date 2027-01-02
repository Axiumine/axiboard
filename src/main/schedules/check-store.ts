// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The condition of a scheduled task and what its checks keep, in a table of their
// own beside `schedules`. No projectId: a row goes with its schedule.
import { writtenByOthers } from '../../../shared/src/schedule-bypass';
import { fieldsOf } from '../../common/unknown-values';
import { normalizeCondition, parseState } from './condition';
import type { Condition, State } from './condition';

/** What is called on the open database. */
interface CheckDatabase {
  exec(sql: string): unknown;
  prepare(sql: string): { run(...values: string[]): unknown; get(...values: string[]): unknown; all(...values: string[]): unknown[] };
}

// The triggers cover every way a row is deleted (a project's too) and every run,
// "Run now" included: after one, the starting state is read again.
const SCHEMA = `
CREATE TABLE IF NOT EXISTS schedule_checks (
  scheduleId TEXT PRIMARY KEY,
  condition TEXT NOT NULL,
  state TEXT,
  awaiting TEXT,
  checkedAt TEXT,
  checkedText TEXT,
  runDay TEXT,
  runCount INTEGER NOT NULL DEFAULT 0
);
CREATE TRIGGER IF NOT EXISTS schedule_checks_gone AFTER DELETE ON schedules
  BEGIN DELETE FROM schedule_checks WHERE scheduleId = OLD.id; END;
CREATE TABLE IF NOT EXISTS schedule_skips (
  scheduleId TEXT NOT NULL,
  at TEXT NOT NULL,
  text TEXT NOT NULL,
  times INTEGER NOT NULL DEFAULT 1
);
CREATE TRIGGER IF NOT EXISTS schedule_skips_gone AFTER DELETE ON schedules
  BEGIN DELETE FROM schedule_skips WHERE scheduleId = OLD.id; END;
CREATE TRIGGER IF NOT EXISTS schedule_checks_ran AFTER UPDATE OF lastRunAt ON schedules
  BEGIN UPDATE schedule_checks SET state = NULL, awaiting = NEW.lastSessionId WHERE scheduleId = NEW.id; END;
`;

interface SavedCheck {
  condition: Condition | null;
  /** The last check and what it said, null before the first one. */
  lastCheck: { at: string; text: string } | null;
  /** The user let it start by itself in Bypass, for what it waits for now (shared/src/schedule-bypass.ts). */
  bypassAllowed?: true;
  /** The checks that did not start the task, the latest first; left out when there are none. */
  skips?: Skip[];
}

interface Skip {
  at: string;
  text: string;
  /** How many checks in a row said it; `at` is the last one. */
  times: number;
  /** The task should have started and could not: the quota, a limit, a check that failed. */
  held?: true;
}

function savedCheck(row: unknown): SavedCheck {
  const { condition, checkedAt, checkedText, bypass } = fieldsOf(row);
  return {
    condition: normalizeCondition(JSON.parse(String(condition))),
    lastCheck: typeof checkedAt === 'string' ? { at: checkedAt, text: String(checkedText) } : null,
    ...(bypass === 1 ? { bypassAllowed: true as const } : {}),
  };
}

const hasColumn = (database: CheckDatabase, table: string, column: string): boolean => database.prepare('SELECT name FROM pragma_table_info(?) WHERE name = ?').all(table, column).length > 0;

/**
 * The user's yes to a start in Bypass. The tasks that were there before it was asked for get it here, once, as the
 * column is made: one that comes later, by any way, has none.
 */
function bypassStatements(database: CheckDatabase) {
  if (!hasColumn(database, 'schedule_checks', 'bypass')) database.exec('BEGIN; ALTER TABLE schedule_checks ADD COLUMN bypass INTEGER NOT NULL DEFAULT 0; UPDATE schedule_checks SET bypass = 1; COMMIT;');
  const allow = database.prepare('UPDATE schedule_checks SET bypass = ? WHERE scheduleId = ? AND condition = ?');
  const forget = database.prepare('UPDATE schedule_checks SET bypass = 0 WHERE scheduleId = ?');
  return {
    /** False when the task waits for something else than the condition the user was shown. */
    allowBypass: (scheduleId: string, condition: Condition | null, allowed: boolean): boolean => fieldsOf(allow.run(allowed ? '1' : '0', scheduleId, JSON.stringify(condition))).changes === 1,
    forgetBypass: (scheduleId: string): void => {
      forget.run(scheduleId);
    },
  };
}

/** How many skipped starts are kept for a task; checks in a row that say the same are one. */
const MAX_SKIPS = 20;

/** The checks that did not start a task, the latest first. */
function skipStatements(database: CheckDatabase) {
  const last = database.prepare('SELECT rowid AS id, text FROM schedule_skips WHERE scheduleId = ? ORDER BY rowid DESC LIMIT 1');
  // A table made before `held` gets it.
  if (!hasColumn(database, 'schedule_skips', 'held')) database.exec('ALTER TABLE schedule_skips ADD COLUMN held INTEGER NOT NULL DEFAULT 0');
  const list = database.prepare('SELECT at, text, times, held FROM schedule_skips WHERE scheduleId = ? ORDER BY rowid DESC');
  const insert = database.prepare('INSERT INTO schedule_skips (scheduleId, at, text, held) VALUES (?, ?, ?, ?)');
  const again = database.prepare('UPDATE schedule_skips SET at = ?, times = times + 1 WHERE rowid = ?');
  const trim = database.prepare(`DELETE FROM schedule_skips WHERE scheduleId = ? AND rowid NOT IN
    (SELECT rowid FROM schedule_skips WHERE scheduleId = ? ORDER BY rowid DESC LIMIT ${MAX_SKIPS})`);
  const clear = database.prepare('DELETE FROM schedule_skips WHERE scheduleId = ?');
  return {
    skips: (scheduleId: string): Skip[] =>
      list.all(scheduleId).map((row) => {
        const { at, text, times, held } = fieldsOf(row);
        return { at: String(at), text: String(text), times: Number(times), ...(held ? { held: true as const } : {}) };
      }),
    skip: (scheduleId: string, at: string, text: string, held = false): void => {
      const latest = last.get(scheduleId);
      const { id, text: said } = fieldsOf(latest);
      if (latest && said === text) again.run(at, String(id));
      else insert.run(scheduleId, at, text, held ? '1' : '0');
      trim.run(scheduleId, scheduleId);
    },
    clearSkips: (scheduleId: string): void => {
      clear.run(scheduleId);
    },
  };
}

/** What a check reads of a row. `version` changes when the condition, the state or the run it waits for does. */
interface CheckRow {
  condition: Condition;
  /** The condition as it is saved. */
  saved: string;
  state: State | null;
  /** The session whose work is not over yet. */
  awaiting: string | null;
  /** The automatic starts on `runDay`. */
  runDay: string | null;
  runCount: number;
  version: string;
}

const textOrNull = (value: unknown): string | null => (typeof value === 'string' ? value : null);

function checkRow(row: unknown): CheckRow | null {
  const { condition: saved, state, awaiting, runDay, runCount } = fieldsOf(row);
  const condition = typeof saved === 'string' ? normalizeCondition(JSON.parse(saved)) : null;
  if (typeof saved !== 'string' || !condition) return null;
  return {
    condition,
    saved,
    state: parseState(textOrNull(state)),
    awaiting: textOrNull(awaiting),
    runDay: textOrNull(runDay),
    runCount: Number(runCount),
    version: JSON.stringify([saved, state, awaiting]),
  };
}

/** The statements of the checks: the state, the run awaited, the last outcome and the count of the day. */
function runStatements(database: CheckDatabase) {
  const select = database.prepare('SELECT condition, state, awaiting, runDay, runCount FROM schedule_checks WHERE scheduleId = ?');
  const awaited = database.prepare('SELECT scheduleId FROM schedule_checks WHERE awaiting = ?');
  const wait = database.prepare('UPDATE schedule_checks SET awaiting = ? WHERE scheduleId = ?');
  const release = database.prepare('UPDATE schedule_checks SET awaiting = NULL WHERE scheduleId = ? AND awaiting = ?');
  const rekey = database.prepare('UPDATE schedule_checks SET awaiting = ? WHERE awaiting = ?');
  const keep = database.prepare('UPDATE schedule_checks SET state = ? WHERE scheduleId = ?');
  const retake = database.prepare('UPDATE schedule_checks SET state = ?, awaiting = NULL WHERE scheduleId = ? AND awaiting = ? AND condition = ?');
  const note = database.prepare('UPDATE schedule_checks SET checkedAt = ?, checkedText = ? WHERE scheduleId = ?');
  const count = database.prepare('UPDATE schedule_checks SET runCount = CASE WHEN runDay = ? THEN runCount + 1 ELSE 1 END, runDay = ? WHERE scheduleId = ?');
  return {
    row: (scheduleId: string): CheckRow | null => checkRow(select.get(scheduleId)),
    /** The tasks that wait for this session. */
    awaitedBy: (sessionId: string): string[] => awaited.all(sessionId).map((row) => String(fieldsOf(row).scheduleId)),
    wait: (scheduleId: string, sessionId: string): void => {
      wait.run(sessionId, scheduleId);
    },
    release: (scheduleId: string, sessionId: string): void => {
      release.run(scheduleId, sessionId);
    },
    rekey: (from: string, to: string): void => {
      rekey.run(to, from);
    },
    keep: (scheduleId: string, state: State): void => {
      keep.run(JSON.stringify(state), scheduleId);
    },
    /** The state at the end of a run, only while that run and its condition are still the ones read for. */
    retake: (scheduleId: string, state: State, run: { awaiting: string; saved: string }): void => {
      retake.run(JSON.stringify(state), scheduleId, run.awaiting, run.saved);
    },
    note: (scheduleId: string, at: string, text: string): void => {
      note.run(at, text, scheduleId);
    },
    count: (scheduleId: string, day: string): void => {
      count.run(day, day, scheduleId);
    },
  };
}

function createCheckStore(database: CheckDatabase) {
  database.exec(SCHEMA);
  const { allowBypass, forgetBypass } = bypassStatements(database);
  const select = database.prepare('SELECT condition, checkedAt, checkedText, bypass FROM schedule_checks WHERE scheduleId = ?');
  const remove = database.prepare('DELETE FROM schedule_checks WHERE scheduleId = ?');
  // A new condition has nothing to compare with yet: the state and the last check were the old one's.
  const write = database.prepare(`INSERT INTO schedule_checks (scheduleId, condition) VALUES (?, ?)
    ON CONFLICT(scheduleId) DO UPDATE SET condition = excluded.condition, state = NULL, awaiting = NULL, checkedAt = NULL, checkedText = NULL`);

  const skipped = skipStatements(database);

  /** A task with no condition has a record only for its skipped starts, such as those of the quota reserve. */
  function get(scheduleId: string): SavedCheck | null {
    const row = select.get(scheduleId);
    const skips = skipped.skips(scheduleId);
    if (!row) return skips.length ? { condition: null, lastCheck: null, skips } : null;
    return { ...savedCheck(row), ...(skips.length ? { skips } : {}) };
  }

  /** Saves or, with null, removes it. False when it was already so: the same one saved again touches nothing. */
  function saveCondition(scheduleId: string, condition: Condition | null): boolean {
    const before = get(scheduleId)?.condition ?? null;
    if (JSON.stringify(before) === JSON.stringify(condition)) return false;
    skipped.clearSkips(scheduleId);
    if (condition) write.run(scheduleId, JSON.stringify(condition));
    else remove.run(scheduleId);
    // The yes was for what others write: a new command, or pull requests in its place, asks for another.
    if (writtenByOthers(before) !== writtenByOthers(condition)) forgetBypass(scheduleId);
    return true;
  }

  return { get, saveCondition, allowBypass, skip: skipped.skip, ...runStatements(database) };
}

export { createCheckStore };
export type { CheckDatabase, CheckRow };
