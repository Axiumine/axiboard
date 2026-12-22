// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What sessions changed in Axiboard with their tools (update_sessions,
// update_project), so that it can be seen and undone: who, what, and the value
// before and after. Never a prompt, a message or a log. It goes after 90 days.

import type Database from 'better-sqlite3';

const KEPT_MS = 90 * 24 * 60 * 60 * 1000;

export type TargetType = 'session' | 'project' | 'track';
export type Values = Record<string, unknown>;

export interface NewChange {
  /** The session that made it, and the project that session was in. */
  sessionId: string;
  projectId: string | null;
  tool: string;
  op: string;
  targetType: TargetType;
  targetId: string;
  /** The project what was changed was in. */
  targetProjectId: string | null;
  /** Empty for what there was nothing of before, as an added track. */
  before: Values;
  after: Values;
  /** Whether the user said yes to it: such a change is not undone. */
  confirmed?: boolean;
}

export interface Change extends NewChange {
  id: number;
  at: number;
  confirmed: boolean;
  undoneAt: number | null;
}

interface ChangeRow extends Omit<Change, 'before' | 'after' | 'confirmed'> {
  before: string;
  after: string;
  confirmed: number;
}

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS session_changes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    at INTEGER NOT NULL,
    sessionId TEXT NOT NULL,
    projectId TEXT,
    tool TEXT NOT NULL,
    op TEXT NOT NULL,
    targetType TEXT NOT NULL,
    targetId TEXT NOT NULL,
    targetProjectId TEXT,
    before TEXT NOT NULL,
    after TEXT NOT NULL,
    confirmed INTEGER NOT NULL DEFAULT 0,
    undoneAt INTEGER
  );
  CREATE INDEX IF NOT EXISTS idx_session_changes_session ON session_changes(sessionId, id);
`;

const changeOf = ({ before, after, confirmed, ...row }: ChangeRow): Change => ({
  ...row, before: JSON.parse(before) as Values, after: JSON.parse(after) as Values, confirmed: confirmed === 1,
});

function prepareAll(database: Database.Database) {
  return {
    insert: database.prepare<[Record<string, unknown>]>(`
      INSERT INTO session_changes (at, sessionId, projectId, tool, op, targetType, targetId, targetProjectId, before, after, confirmed)
      VALUES (@at, @sessionId, @projectId, @tool, @op, @targetType, @targetId, @targetProjectId, @before, @after, @confirmed)
    `),
    get: database.prepare<[number], ChangeRow>('SELECT * FROM session_changes WHERE id = ?'),
    last: database.prepare<[string], ChangeRow>('SELECT * FROM session_changes WHERE sessionId = ? AND undoneAt IS NULL ORDER BY id DESC LIMIT 1'),
    markUndone: database.prepare<[number, number]>('UPDATE session_changes SET undoneAt = ? WHERE id = ?'),
    rekeyMaker: database.prepare<[string, string]>('UPDATE session_changes SET sessionId = ? WHERE sessionId = ?'),
    rekeyTarget: database.prepare<[string, string]>("UPDATE session_changes SET targetId = ? WHERE targetType = 'session' AND targetId = ?"),
    prune: database.prepare<[number]>('DELETE FROM session_changes WHERE at < ?'),
  };
}

export class ChangeLog {
  private readonly now: () => number;
  private readonly stmts: ReturnType<typeof prepareAll>;

  constructor(database: Database.Database, now: () => number = Date.now) {
    database.exec(SCHEMA);
    this.now = now;
    this.stmts = prepareAll(database);
    this.prune();
  }

  private prune(): void {
    this.stmts.prune.run(this.now() - KEPT_MS);
  }

  /** Returns the change's id. */
  record({ confirmed = false, before, after, ...change }: NewChange): number {
    this.prune();
    const row = { ...change, at: this.now(), before: JSON.stringify(before), after: JSON.stringify(after), confirmed: Number(confirmed) };
    return Number(this.stmts.insert.run(row).lastInsertRowid);
  }

  get(id: number): Change | null {
    const row = this.stmts.get.get(id);
    return row ? changeOf(row) : null;
  }

  /** The newest change of a session that is not undone. */
  last(sessionId: string): Change | null {
    const row = this.stmts.last.get(sessionId);
    return row ? changeOf(row) : null;
  }

  markUndone(id: number): void {
    this.stmts.markUndone.run(this.now(), id);
  }

  /** A session changed its id: what it did, and what was done to it, follow. */
  rekey(from: string, to: string): void {
    this.stmts.rekeyMaker.run(to, from);
    this.stmts.rekeyTarget.run(to, from);
  }
}

/** A project is deleted: what its sessions did and what was done to it or to them goes. `sessionIds` are its sessions. */
export function forgetChanges(database: Database.Database, projectId: string, sessionIds: readonly string[]): void {
  database.exec(SCHEMA);
  database.prepare('DELETE FROM session_changes WHERE projectId = ? OR targetProjectId = ?').run(projectId, projectId);
  const ofSession = database.prepare("DELETE FROM session_changes WHERE sessionId = ? OR (targetType = 'session' AND targetId = ?)");
  for (const id of sessionIds) ofSession.run(id, id);
}
