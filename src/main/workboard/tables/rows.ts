// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The records of one table as they are read and written (store.ts).
import type Database from 'better-sqlite3';
import type { KeptRecord, RecordChange } from '../../../../shared/src/workboard/data/ops';
import type { TableRecord } from '../../../../shared/src/workboard/data/model';
import type { DeletedRecord } from '../../../../shared/src/workboard/data/answers';
import { recordOf, type RecordRow } from './schema';

const COLUMNS = 'id, ord, body, author, ver, deletedAt';

export function readRecord(database: Database.Database, tableId: string, id: string): KeptRecord | null {
  const row = database.prepare<[string, string], RecordRow>(`SELECT ${COLUMNS} FROM workboard_records WHERE tableId = ? AND id = ?`).get(tableId, id);
  return row ? { record: recordOf(row), isDeleted: row.deletedAt !== null } : null;
}

/** The records that are there, in their order; a page of them when asked. */
export function liveRecords(database: Database.Database, tableId: string, { offset = 0, limit = -1 }: { offset?: number; limit?: number } = {}): TableRecord[] {
  return database.prepare<[string, number, number], RecordRow>(`SELECT ${COLUMNS} FROM workboard_records WHERE tableId = ? AND deletedAt IS NULL ORDER BY ord, id LIMIT ? OFFSET ?`).all(tableId, limit, offset).map(recordOf);
}

export function countRecords(database: Database.Database, tableId: string): number {
  return database.prepare<[string], { count: number }>('SELECT COUNT(*) AS count FROM workboard_records WHERE tableId = ? AND deletedAt IS NULL').get(tableId)?.count ?? 0;
}

export function lastOrder(database: Database.Database, tableId: string): string {
  return database.prepare<[string], { ord: string }>('SELECT ord FROM workboard_records WHERE tableId = ? ORDER BY ord DESC LIMIT 1').get(tableId)?.ord ?? '';
}

/** What changed after a revision: the records that are there, and the ids of those that are gone. */
export function recordsSince(database: Database.Database, tableId: string, rev: number): { records: TableRecord[]; gone: string[] } {
  const rows = database.prepare<[string, number], RecordRow>(`SELECT ${COLUMNS} FROM workboard_records WHERE tableId = ? AND rev > ?`).all(tableId, rev);
  return { records: rows.filter(({ deletedAt }) => deletedAt === null).map(recordOf), gone: rows.filter(({ deletedAt }) => deletedAt !== null).map(({ id }) => id) };
}

export function deletedRecords(database: Database.Database, tableId: string, limit: number): DeletedRecord[] {
  const rows = database.prepare<[string, number], RecordRow>(`SELECT ${COLUMNS} FROM workboard_records WHERE tableId = ? AND deletedAt IS NOT NULL ORDER BY deletedAt DESC LIMIT ?`).all(tableId, limit);
  return rows.flatMap((row) => (row.deletedAt === null ? [] : [{ record: recordOf(row), deletedAt: row.deletedAt }]));
}

interface Written {
  tableId: string;
  projectId: string;
  rev: number;
  at: string;
}

export function writeRecords(database: Database.Database, { tableId, projectId, rev, at }: Written, changes: readonly RecordChange[]): void {
  const save = database.prepare<[string, string, string, string, string, string | null, number, number, string, string | null]>('INSERT OR REPLACE INTO workboard_records (tableId, id, projectId, ord, body, author, ver, rev, updatedAt, deletedAt) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)');
  for (const { id, after } of changes) {
    const { order, values, by, ver } = after.record;
    save.run(tableId, id, projectId, order, JSON.stringify(values), by ?? null, ver, rev, at, after.isDeleted ? at : null);
  }
}
