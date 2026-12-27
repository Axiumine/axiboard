// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What harnesses/opencode.ts holds of OpenCode's database.

/** A cached prepared statement, as node:sqlite and better-sqlite3 both have it. */
export interface Statement {
  all(...params: unknown[]): unknown[];
  get(...params: unknown[]): unknown;
}

/** The part of a connection this module uses, common to node:sqlite and better-sqlite3. */
export interface Db {
  prepare(sql: string): Statement;
  close(): void;
}

export interface Conn {
  file: string;
  ino: number;
  db: Db;
  schema: unknown;
  hasTables: boolean;
  hasParts: boolean;
  stmts: Map<string, Statement>;
}

/** A row of session_v2 (SELECT *), the columns read here. */
export interface SessionV2Row {
  id: string;
  parent_id: string | null;
  time_archived: number | null;
  directory: string | null;
  time_created: number;
  time_updated: number;
  title: unknown;
}

/** A row of session_message, as selected. */
export interface MessageRow {
  id: string;
  type: string;
  seq: number;
  time_created: number;
  data: unknown;
}
