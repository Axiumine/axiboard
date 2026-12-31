// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The queue of the night shift in the database: one row for each todo or plan item handed over.

import type Database from 'better-sqlite3';
import type { NightStatus } from '../../common/ipc/agents-unattended-api';

export interface NightItem {
  id: string;
  /** The items handed over together, which run `parallel` at a time. */
  batchId: string;
  projectId: string;
  /** The repository its worktree is made in. */
  repository: string;
  source: 'todo' | 'item';
  text: string;
  entryId: string;
  profileId: string;
  startAt: number;
  until: number;
  parallel: number;
  status: NightStatus;
  sessionId: string | null;
  branch: string | null;
  detail: string;
  startedAt: number | null;
  endedAt: number | null;
}

export type NightChange = Partial<Pick<NightItem, 'status' | 'sessionId' | 'branch' | 'detail' | 'startedAt' | 'endedAt' | 'profileId' | 'startAt' | 'until'>>;

const COLUMNS = ['id', 'batchId', 'projectId', 'repository', 'source', 'text', 'entryId', 'profileId', 'startAt', 'until', 'parallel', 'status', 'sessionId', 'branch', 'detail', 'startedAt', 'endedAt'] as const;
const CHANGEABLE = new Set<string>(['status', 'sessionId', 'branch', 'detail', 'startedAt', 'endedAt', 'profileId', 'startAt', 'until']);
/** Those that are over stay a week. */
const KEPT_MS = 7 * 24 * 60 * 60 * 1000;

export class NightStore {
  readonly #db: Database.Database;

  constructor(db: Database.Database) {
    this.#db = db;
  }

  list(): NightItem[] {
    return this.#db.prepare<[], NightItem>('SELECT * FROM agent_night_items ORDER BY startAt, rowid').all();
  }

  get(id: string): NightItem | null {
    return this.#db.prepare<[string], NightItem>('SELECT * FROM agent_night_items WHERE id = ?').get(id) ?? null;
  }

  add(items: readonly NightItem[]): void {
    const values = COLUMNS.map((name) => `@${name}`).join(', ');
    const insert = this.#db.prepare<[Record<string, unknown>]>(`INSERT INTO agent_night_items (${COLUMNS.join(', ')}) VALUES (${values})`);
    for (const item of items) insert.run({ ...item });
  }

  change(id: string, change: NightChange): void {
    const names = Object.keys(change).filter((name) => CHANGEABLE.has(name));
    if (!names.length) return;
    const set = names.map((name) => `${name} = @${name}`).join(', ');
    this.#db.prepare<[Record<string, unknown>]>(`UPDATE agent_night_items SET ${set} WHERE id = @id`).run({ ...change, id });
  }

  /** The session is known under another id now. */
  rekey(from: string, to: string): void {
    this.#db.prepare<[string, string]>('UPDATE agent_night_items SET sessionId = ? WHERE sessionId = ?').run(to, from);
  }

  sweep(now: number): void {
    this.#db.prepare<[number]>("DELETE FROM agent_night_items WHERE status NOT IN ('queued', 'running') AND COALESCE(endedAt, until) < ?").run(now - KEPT_MS);
  }
}
