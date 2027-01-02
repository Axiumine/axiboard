// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What agents changed in the tables, kept to show it and to take it back.
import type Database from 'better-sqlite3';
import type { AgentTableChange } from '../../../../shared/src/workboard/data/answers';
import type { TableChanges } from '../../../../shared/src/workboard/data/ops';
import type { Author } from '../../../../shared/src/workboard/types';
import type { TableChangeRow } from './schema';

/** The ids of these changes begin so, to tell them from those of the boards. */
export const TABLE_CHANGE = 'tbl-';
const SHOWN = 100;

/** A table that an agent made or deleted, with no change inside it. */
export interface WholeTable {
  table: 'made' | 'removed';
  records: [];
}

interface Noted {
  id: string;
  tableId: string;
  projectId: string;
  at: string;
  summary: string;
  changes: TableChanges | WholeTable;
}

export function noteChange(database: Database.Database, { session, name }: Author, { id, tableId, projectId, at, summary, changes }: Noted): void {
  database.prepare<[string, string, string, string, string, string, string, string]>('INSERT INTO workboard_table_changes (id, tableId, projectId, sessionId, author, at, summary, changes) VALUES (?, ?, ?, ?, ?, ?, ?, ?)').run(id, tableId, projectId, session ?? '', name, at, summary, JSON.stringify(changes));
}

const shown = ({ id, sessionId, author, at, summary, revertedAt }: TableChangeRow): AgentTableChange => ({ id, by: { session: sessionId, name: author }, at, summary, isReverted: revertedAt !== null });

export function agentChanges(database: Database.Database, tableId: string): AgentTableChange[] {
  return database.prepare<[string, number], TableChangeRow>('SELECT * FROM workboard_table_changes WHERE tableId = ? ORDER BY at DESC, rowid DESC LIMIT ?').all(tableId, SHOWN).map(shown);
}

export function changeRow(database: Database.Database, projectId: string, id: string): TableChangeRow | undefined {
  return database.prepare<[string, string], TableChangeRow>('SELECT * FROM workboard_table_changes WHERE id = ? AND projectId = ?').get(id, projectId);
}

export function markReverted(database: Database.Database, id: string, at: string): void {
  database.prepare<[string, string]>('UPDATE workboard_table_changes SET revertedAt = ? WHERE id = ?').run(at, id);
}

/** How many records the agents of a session took away from a table since a time. */
export function removedBy(database: Database.Database, tableId: string, sessionId: string, since: Date): number {
  const rows = database.prepare<[string, string, string], { changes: string }>('SELECT changes FROM workboard_table_changes WHERE tableId = ? AND sessionId = ? AND at >= ?').all(tableId, sessionId, since.toISOString());
  return rows.flatMap(({ changes }) => (JSON.parse(changes) as TableChanges).records).filter(({ before, after }) => after.isDeleted && before?.isDeleted === false).length;
}
