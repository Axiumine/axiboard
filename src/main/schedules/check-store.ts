// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The condition of a scheduled task and what its checks keep, in a table of their
// own beside `schedules`. No projectId: a row goes with its schedule.
import { fieldsOf } from '../../common/unknown-values';
import { normalizeCondition } from './condition';
import type { Condition } from './condition';

/** What is called on the open database. */
interface CheckDatabase {
  exec(sql: string): unknown;
  prepare(sql: string): { run(...values: string[]): unknown; get(...values: string[]): unknown };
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
CREATE TRIGGER IF NOT EXISTS schedule_checks_ran AFTER UPDATE OF lastRunAt ON schedules
  BEGIN UPDATE schedule_checks SET state = NULL, awaiting = NEW.lastSessionId WHERE scheduleId = NEW.id; END;
`;

interface SavedCheck {
  condition: Condition | null;
  /** The last check and what it said, null before the first one. */
  lastCheck: { at: string; text: string } | null;
}

function savedCheck(row: unknown): SavedCheck {
  const { condition, checkedAt, checkedText } = fieldsOf(row);
  return {
    condition: normalizeCondition(JSON.parse(String(condition))),
    lastCheck: typeof checkedAt === 'string' ? { at: checkedAt, text: String(checkedText) } : null,
  };
}

function createCheckStore(database: CheckDatabase) {
  database.exec(SCHEMA);
  const select = database.prepare('SELECT condition, checkedAt, checkedText FROM schedule_checks WHERE scheduleId = ?');
  const remove = database.prepare('DELETE FROM schedule_checks WHERE scheduleId = ?');
  // A new condition has nothing to compare with yet: the state and the last check were the old one's.
  const write = database.prepare(`INSERT INTO schedule_checks (scheduleId, condition) VALUES (?, ?)
    ON CONFLICT(scheduleId) DO UPDATE SET condition = excluded.condition, state = NULL, awaiting = NULL, checkedAt = NULL, checkedText = NULL`);

  function get(scheduleId: string): SavedCheck | null {
    const row = select.get(scheduleId);
    return row ? savedCheck(row) : null;
  }

  /** Saves or, with null, removes it. False when it was already so: the same one saved again touches nothing. */
  function saveCondition(scheduleId: string, condition: Condition | null): boolean {
    const before = get(scheduleId)?.condition ?? null;
    if (JSON.stringify(before) === JSON.stringify(condition)) return false;
    if (condition) write.run(scheduleId, JSON.stringify(condition));
    else remove.run(scheduleId);
    return true;
  }

  return { get, saveCondition };
}

export { createCheckStore };
export type { CheckDatabase };
