// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What sessions changed in Axiboard with their tools, so that it can be seen
// and, where it can, undone: who, what, the value before and after, and
// whether the user said yes to it. Never a prompt, a message or a log. It goes after 90 days.
// The voice (voice/voice-changes.ts) is one of them, under an id no session has, and what it does on
// the screen is here too: what kind of thing, in which app, and how it ended, never what was written or seen.

import type Database from 'better-sqlite3';

const KEPT_MS = 90 * 24 * 60 * 60 * 1000;

/**
 * 'screen': an app, by its name, which a step of an approved plan used. Such a change is always `confirmed`.
 * 'workboard': a change of a board, by the id it has there (workboard/store.ts).
 */
export type TargetType = 'session' | 'project' | 'track' | 'task' | 'schedule' | 'screen' | 'workboard';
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
  /** Whether the user said yes to it: such a change is not undone (isFinal in undo-change.ts). */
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
  ...row,
  before: JSON.parse(before) as Values,
  after: JSON.parse(after) as Values,
  confirmed: confirmed === 1,
});

function prepareAll(database: Database.Database) {
  return {
    insert: database.prepare<[Record<string, unknown>]>(`
      INSERT INTO session_changes (at, sessionId, projectId, tool, op, targetType, targetId, targetProjectId, before, after, confirmed)
      VALUES (@at, @sessionId, @projectId, @tool, @op, @targetType, @targetId, @targetProjectId, @before, @after, @confirmed)
    `),
    get: database.prepare<[number], ChangeRow>('SELECT * FROM session_changes WHERE id = ?'),
    last: database.prepare<[string], ChangeRow>("SELECT * FROM session_changes WHERE sessionId = ? AND undoneAt IS NULL AND confirmed = 0 AND targetType <> 'task' ORDER BY id DESC LIMIT 1"),
    ofSession: database.prepare<[string], ChangeRow>('SELECT * FROM session_changes WHERE sessionId = ? ORDER BY id DESC LIMIT 200'),
    sessions: database.prepare<[], { sessionId: string }>('SELECT DISTINCT sessionId FROM session_changes'),
    markUndone: database.prepare<[number, number]>('UPDATE session_changes SET undoneAt = ? WHERE id = ?'),
    markTargetUndone: database.prepare<[number, string, string]>('UPDATE session_changes SET undoneAt = ? WHERE targetType = ? AND targetId = ? AND undoneAt IS NULL'),
    rekeyMaker: database.prepare<[string, string]>('UPDATE session_changes SET sessionId = ? WHERE sessionId = ?'),
    rekeyTarget: database.prepare<[string, string]>("UPDATE session_changes SET targetId = ? WHERE targetType = 'session' AND targetId = ?"),
    prune: database.prepare<[number]>('DELETE FROM session_changes WHERE at < ?'),
  };
}

export class ChangeLog {
  private readonly now: () => number;
  private readonly stmts: ReturnType<typeof prepareAll>;
  private readonly changed: () => void;

  /** `changed` is called after what a window shows of the log has changed. */
  constructor(database: Database.Database, now: () => number = Date.now, changed: () => void = () => {}) {
    database.exec(SCHEMA);
    this.now = now;
    this.changed = changed;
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
    const id = Number(this.stmts.insert.run(row).lastInsertRowid);
    this.changed();
    return id;
  }

  /** A session's changes, the newest first; the last 200. */
  of(sessionId: string): Change[] {
    return this.stmts.ofSession.all(sessionId).map(changeOf);
  }

  /** The sessions that have changes. */
  sessions(): string[] {
    return this.stmts.sessions.all().map((row) => row.sessionId);
  }

  get(id: number): Change | null {
    const row = this.stmts.get.get(id);
    return row ? changeOf(row) : null;
  }

  /** The newest change of a session that can be undone and is not. */
  last(sessionId: string): Change | null {
    const row = this.stmts.last.get(sessionId);
    return row ? changeOf(row) : null;
  }

  /** What was done to something was undone elsewhere, as on the board itself. */
  markTargetUndone(type: TargetType, id: string): void {
    if (this.stmts.markTargetUndone.run(this.now(), type, id).changes) this.changed();
  }

  markUndone(id: number): void {
    this.stmts.markUndone.run(this.now(), id);
    this.changed();
  }

  /**
   * A session changed its id: what it did follows. What was done to it follows
   * only when that `moved` to the new id with it: a branch leaves the old
   * conversation there, with its name, star and archive.
   */
  rekey(from: string, to: string, moved: boolean): void {
    const made = this.stmts.rekeyMaker.run(to, from).changes;
    const done = moved ? this.stmts.rekeyTarget.run(to, from).changes : 0;
    if (made || done) this.changed();
  }
}

/** The last changes made to a project, or by its sessions, the newest first. */
export function changesAbout(database: Database.Database, projectId: string, limit: number): Change[] {
  database.exec(SCHEMA);
  const rows = database.prepare<[string, string, number], ChangeRow>('SELECT * FROM session_changes WHERE projectId = ? OR targetProjectId = ? ORDER BY id DESC LIMIT ?');
  return rows.all(projectId, projectId, limit).map(changeOf);
}

/** A project is deleted: what its sessions did and what was done to it or to them goes. `sessionIds` are its sessions. */
export function forgetChanges(database: Database.Database, projectId: string, sessionIds: readonly string[]): void {
  database.exec(SCHEMA);
  database.prepare('DELETE FROM session_changes WHERE projectId = ? OR targetProjectId = ?').run(projectId, projectId);
  const ofSession = database.prepare("DELETE FROM session_changes WHERE sessionId = ? OR (targetType = 'session' AND targetId = ?)");
  for (const id of sessionIds) ofSession.run(id, id);
}
