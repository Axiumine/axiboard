// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the Workboard in the database. A table is its name, properties and views; each record is a row of its own,
// with its values as JSON. What agents changed is kept before and after, so that it can be taken back.
import type Database from 'better-sqlite3';
import type { TableDef, TableRecord, Values } from '../../../../shared/src/workboard/data/model';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS workboard_tables (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    name TEXT NOT NULL,
    def TEXT NOT NULL,
    position INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_workboard_tables_project ON workboard_tables(projectId);
  CREATE TABLE IF NOT EXISTS workboard_records (
    tableId TEXT NOT NULL,
    id TEXT NOT NULL,
    projectId TEXT NOT NULL,
    ord TEXT NOT NULL,
    body TEXT NOT NULL,
    author TEXT,
    ver INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT,
    PRIMARY KEY (tableId, id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS idx_workboard_records_rev ON workboard_records(tableId, rev);
  CREATE INDEX IF NOT EXISTS idx_workboard_records_order ON workboard_records(tableId, ord);
  CREATE INDEX IF NOT EXISTS idx_workboard_records_deleted ON workboard_records(deletedAt) WHERE deletedAt IS NOT NULL;
  CREATE TABLE IF NOT EXISTS workboard_table_changes (
    id TEXT PRIMARY KEY,
    tableId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    author TEXT NOT NULL,
    at TEXT NOT NULL,
    summary TEXT NOT NULL,
    changes TEXT NOT NULL,
    revertedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_workboard_table_changes ON workboard_table_changes(tableId, at);
  CREATE INDEX IF NOT EXISTS idx_workboard_table_changes_session ON workboard_table_changes(sessionId);`;

const TABLES = ['workboard_table_changes', 'workboard_records', 'workboard_tables'] as const;

export interface TableRow {
  id: string;
  projectId: string;
  name: string;
  def: string;
  position: number;
  rev: number;
  deletedAt: string | null;
}
export interface RecordRow {
  id: string;
  ord: string;
  body: string;
  author: string | null;
  ver: number;
  deletedAt: string | null;
}
export interface TableChangeRow {
  id: string;
  tableId: string;
  sessionId: string;
  author: string;
  at: string;
  summary: string;
  changes: string;
  revertedAt: string | null;
}

export const defOf = ({ name, def }: Pick<TableRow, 'name' | 'def'>): TableDef => ({ ...(JSON.parse(def) as Omit<TableDef, 'name'>), name });

export const recordOf = ({ id, ord, body, author, ver }: RecordRow): TableRecord => ({ id, order: ord, ver, values: JSON.parse(body) as Values, ...(author !== null && { by: author }) });

export function createWorkboardDataTables(database: Database.Database): void {
  database.exec(SCHEMA);
}

/** What goes with a project that is deleted. */
export function forgetTables(database: Database.Database, projectId: string): void {
  for (const table of TABLES) database.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`).run(projectId);
}

export function rekeyTables(database: Database.Database, from: string, to: string): void {
  database.prepare<[string, string]>('UPDATE workboard_table_changes SET sessionId = ? WHERE sessionId = ?').run(to, from);
}

/** What was taken away before `day` goes for good, with what agents changed before then; a table with its records. */
export function sweepTables(database: Database.Database, day: string): void {
  database
    .transaction(() => {
      database.prepare<[string]>('DELETE FROM workboard_records WHERE tableId IN (SELECT id FROM workboard_tables WHERE deletedAt < ?)').run(day);
      database.prepare<[string]>('DELETE FROM workboard_table_changes WHERE tableId IN (SELECT id FROM workboard_tables WHERE deletedAt < ?)').run(day);
      database.prepare<[string]>('DELETE FROM workboard_tables WHERE deletedAt < ?').run(day);
      database.prepare<[string]>('DELETE FROM workboard_records WHERE deletedAt < ?').run(day);
      database.prepare<[string]>('DELETE FROM workboard_table_changes WHERE at < ?').run(day);
    })
    .immediate();
}
