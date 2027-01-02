// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tables of the Workboard. An element is kept whole, as JSON, beside what is looked for: its board, its versions, when
// it was taken away. The session that changed it last is a column of its own, as a session may change its id. What agents changed is kept too, before and after, so that it can be taken back.
import type Database from 'better-sqlite3';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS workboards (
    id TEXT PRIMARY KEY,
    projectId TEXT NOT NULL,
    name TEXT NOT NULL,
    paper TEXT NOT NULL,
    position INTEGER NOT NULL,
    rev INTEGER NOT NULL,
    createdAt TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_workboards_project ON workboards(projectId);
  CREATE TABLE IF NOT EXISTS workboard_elements (
    boardId TEXT NOT NULL,
    id TEXT NOT NULL,
    projectId TEXT NOT NULL,
    body TEXT NOT NULL,
    session TEXT,
    rev INTEGER NOT NULL,
    updatedAt TEXT NOT NULL,
    deletedAt TEXT,
    PRIMARY KEY (boardId, id)
  ) WITHOUT ROWID;
  CREATE INDEX IF NOT EXISTS idx_workboard_elements_rev ON workboard_elements(boardId, rev);
  CREATE INDEX IF NOT EXISTS idx_workboard_elements_session ON workboard_elements(session) WHERE session IS NOT NULL;
  CREATE INDEX IF NOT EXISTS idx_workboard_elements_deleted ON workboard_elements(deletedAt) WHERE deletedAt IS NOT NULL;
  CREATE TABLE IF NOT EXISTS workboard_changes (
    id TEXT PRIMARY KEY,
    boardId TEXT NOT NULL,
    projectId TEXT NOT NULL,
    sessionId TEXT NOT NULL,
    author TEXT NOT NULL,
    at TEXT NOT NULL,
    summary TEXT NOT NULL,
    changes TEXT NOT NULL,
    files TEXT NOT NULL,
    revertedAt TEXT
  );
  CREATE INDEX IF NOT EXISTS idx_workboard_changes_board ON workboard_changes(boardId, at);
  CREATE INDEX IF NOT EXISTS idx_workboard_changes_session ON workboard_changes(sessionId);`;

const TABLES = ['workboard_changes', 'workboard_elements', 'workboards'] as const;

export interface BoardRow {
  id: string;
  projectId: string;
  name: string;
  paper: string;
  position: number;
  rev: number;
  createdAt: string;
  updatedAt: string;
  deletedAt: string | null;
}
export interface ElementRow {
  id: string;
  body: string;
  session: string | null;
  rev: number;
  deletedAt: string | null;
}
export interface ChangeRow {
  id: string;
  boardId: string;
  sessionId: string;
  author: string;
  at: string;
  summary: string;
  changes: string;
  files: string;
  revertedAt: string | null;
}

export function createWorkboardTables(database: Database.Database): void {
  database.exec(SCHEMA);
}

/** A session changed its id: what it did follows. */
export function rekeyWorkboards(database: Database.Database, from: string, to: string): void {
  database.prepare<[string, string]>('UPDATE workboard_elements SET session = ? WHERE session = ?').run(to, from);
  database.prepare<[string, string]>('UPDATE workboard_changes SET sessionId = ? WHERE sessionId = ?').run(to, from);
}

/** What goes with a project that is deleted. */
export function forgetWorkboards(database: Database.Database, projectId: string): void {
  for (const table of TABLES) database.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`).run(projectId);
}

/** What was taken away before `day` goes for good, with what agents changed before then; a board with what is on it. */
export function sweepWorkboards(database: Database.Database, day: string): void {
  database
    .transaction(() => {
      database.prepare<[string]>('DELETE FROM workboard_elements WHERE boardId IN (SELECT id FROM workboards WHERE deletedAt < ?)').run(day);
      database.prepare<[string]>('DELETE FROM workboard_changes WHERE boardId IN (SELECT id FROM workboards WHERE deletedAt < ?)').run(day);
      database.prepare<[string]>('DELETE FROM workboards WHERE deletedAt < ?').run(day);
      database.prepare<[string]>('DELETE FROM workboard_elements WHERE deletedAt < ?').run(day);
      database.prepare<[string]>('DELETE FROM workboard_changes WHERE at < ?').run(day);
    })
    .immediate();
}
