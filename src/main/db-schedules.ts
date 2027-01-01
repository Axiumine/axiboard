// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The scheduled tasks of the database (db.ts), and the sessions they started.

import type Database from 'better-sqlite3';
import { updatePatch } from './db-patch';
import type { Statements } from './db-statements';
import type { Schedule, ScheduleInput, ScheduleRow } from './db-types';

const SCHEDULE_PATCH_KEYS = ['name', 'trackId', 'cwd', 'prompt', 'every', 'atHour', 'atMinute', 'weekday', 'cron', 'runAt', 'cli', 'enabled', 'catchUp', 'lastRunAt', 'lastSessionId', 'sessionConfig', 'agentProfileId', 'agentApproval'];

/** A value that is left out, or empty, is stored as null. */
const orNull = <T>(value: T): NonNullable<T> | null => value || null;

function scheduleFromRow(row: ScheduleRow | undefined): Schedule | null {
  return row ? { ...row, sessionConfig: row.sessionConfig ? (JSON.parse(row.sessionConfig) as Record<string, unknown>) : {} } : null;
}

/** The values of a new schedule, in the order of scheduleInsert. */
function scheduleValues(row: ScheduleInput) {
  return [
    row.id,
    row.name,
    orNull(row.projectId),
    orNull(row.trackId),
    orNull(row.cwd),
    row.prompt,
    row.every,
    row.atHour ?? null,
    row.atMinute ?? null,
    row.weekday ?? null,
    orNull(row.cron),
    orNull(row.cli),
    row.enabled === false ? 0 : 1,
    row.catchUp ? 1 : 0,
    orNull(row.sourceFile),
    orNull(row.lastRunAt),
    orNull(row.lastSessionId),
    row.created,
    JSON.stringify(row.sessionConfig || {}),
    orNull(row.runAt),
    orNull(row.agentProfileId),
    orNull(row.agentApproval),
  ];
}

export function scheduleStore(db: Database.Database, stmts: Statements) {
  function listSchedules(): Array<Schedule | null> {
    return stmts.schedulesListAll.all().map(scheduleFromRow);
  }

  function listSchedulesByProject(projectId: string): Array<Schedule | null> {
    return stmts.schedulesListByProject.all(projectId).map(scheduleFromRow);
  }

  function getSchedule(id: string): Schedule | null {
    return scheduleFromRow(stmts.scheduleGet.get(id));
  }

  function insertSchedule(row: ScheduleInput): void {
    stmts.scheduleInsert.run(...scheduleValues(row));
  }

  function getImportedScheduleFiles(): string[] {
    return stmts.scheduleImportList.all().map((row) => row.sourceFile);
  }

  // Both writes commit together. A failed schedule insert leaves the file
  // eligible for retry; a repeated scan cannot create a second schedule.
  const importLegacySchedule = db.transaction((row: ScheduleInput): boolean => {
    if (!row.sourceFile) throw new Error('An imported schedule needs a source file');
    const recorded = stmts.scheduleImportRecord.run(row.sourceFile, row.created);
    if (!recorded.changes) return false;
    insertSchedule(row);
    return true;
  });

  return { listSchedules, listSchedulesByProject, getSchedule, insertSchedule, getImportedScheduleFiles, importLegacySchedule };
}

export function scheduleEdits(db: Database.Database, stmts: Statements) {
  function updateSchedule(id: string, patch: Record<string, unknown>): number {
    const clean = { ...patch };
    if ('sessionConfig' in clean) clean.sessionConfig = JSON.stringify(clean.sessionConfig || {});
    if ('enabled' in clean) clean.enabled = clean.enabled ? 1 : 0;
    if ('catchUp' in clean) clean.catchUp = clean.catchUp ? 1 : 0;
    return updatePatch(db, { table: 'schedules', allowed: SCHEDULE_PATCH_KEYS }, id, clean);
  }

  const deleteScheduleTx = db.transaction((id: string) => {
    const row = stmts.scheduleGet.get(id);
    if (row?.sourceFile) stmts.scheduleImportRecord.run(row.sourceFile, row.created);
    stmts.scheduleLinkClear.run(id);
    stmts.scheduleDelete.run(id);
  });

  function deleteSchedule(id: string): void {
    // Immediate: it reads before it writes (db-launches.ts, rekeySessionLaunch).
    deleteScheduleTx.immediate(id);
  }

  return { updateSchedule, deleteSchedule };
}

export function scheduleRuns(db: Database.Database, stmts: Statements) {
  /** A session started by a schedule: the row remembers it, and the schedule remembers the run. */
  const recordScheduleRunTx = db.transaction((scheduleId: string, sessionId: string, at: string) => {
    stmts.scheduleLinkSet.run(sessionId, scheduleId, at);
    db.prepare<[string, string, string]>('UPDATE schedules SET lastRunAt = ?, lastSessionId = ? WHERE id = ?').run(at, sessionId, scheduleId);
  });

  function recordScheduleRun(scheduleId: string, sessionId: string, at: string): void {
    recordScheduleRunTx(scheduleId, sessionId, at);
  }

  // A session whose id changes keeps its schedule link, and the schedule knows it by the new id. What it was before a
  // fork keeps the link too, as it keeps who launched it: resumed, it must not pass for one that the user started.
  const rekeyScheduleSessionTx = db.transaction((fromId: string, toId: string) => {
    const row = stmts.get.get(fromId);
    if (row?.scheduleId) stmts.scheduleLinkSet.run(toId, row.scheduleId, row.scheduledAt);
    stmts.scheduleRekeySession.run(toId, fromId);
  });

  function rekeyScheduleSession(fromId: string, toId: string): void {
    rekeyScheduleSessionTx.immediate(fromId, toId); // immediate: it reads before it writes
  }

  return { recordScheduleRun, rekeyScheduleSession };
}
