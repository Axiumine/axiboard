// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The layouts of the Overview in the database: a row for each project that has its own, and one for the common layout,
// which every other project shows. A row that cannot be read (damaged, or of a newer version) stays where it is and
// counts as not there, so the next layout saved in its place replaces it: who edits it is told before (`unreadable`).
import type Database from 'better-sqlite3';
import { DEFAULT_LAYOUT } from '../../../shared/src/overview/catalog';
import { checkLayout } from '../../../shared/src/overview/layout';
import type { OverviewLayoutDto, SavedLayout, SaveOverviewLayoutAnswer } from '../../../shared/src/remote/dto-overview';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS overview_layouts (
    projectId TEXT PRIMARY KEY,
    layout TEXT NOT NULL,
    revision INTEGER NOT NULL,
    modified TEXT NOT NULL
  );`;

/** The common layout's row, in place of a project's id. */
const COMMON = '';

export interface OverviewLayoutsOptions {
  now?: () => number;
  /** Told once of each row that cannot be read. */
  warn?: (message: string) => void;
}

function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

export class OverviewLayouts {
  readonly #db: Database.Database;
  readonly #now: () => number;
  readonly #warn: (message: string) => void;
  /** The rows already warned about. */
  readonly #unreadable = new Set<string>();

  constructor(database: Database.Database, { now = Date.now, warn = () => {} }: OverviewLayoutsOptions = {}) {
    this.#db = database;
    this.#now = now;
    this.#warn = warn;
    database.exec(SCHEMA);
  }

  /** What a project shows, and the common layout beside it. */
  get(projectId: string): OverviewLayoutDto {
    const common = this.#common();
    const own = this.#read(projectId);
    return { layout: common.layout, revision: 0, ...own, own: own !== null && 'layout' in own, common };
  }

  /** Saves a project's layout, or with null the common one, unless it changed since `revision`. */
  save(projectId: string | null, layout: unknown, revision: number): SaveOverviewLayoutAnswer {
    const checked = checkLayout(layout);
    if (!checked.ok) return { error: `The layout was not saved: ${checked.error}.` };
    // Taken before reading: nobody saves between the check of the revision and the write.
    return this.#db
      .transaction((): SaveOverviewLayoutAnswer => {
        const current = projectId === null ? this.#common() : this.get(projectId);
        if (current.revision !== revision) return { stale: true, layout: current.layout, revision: current.revision };
        const at = this.#now();
        // A row starts from the time, not from 1, and only grows: a revision remembered from before a reset is never that of a new row.
        const next = Math.max(at, revision + 1);
        this.#db.prepare<[string, string, number, string]>('INSERT OR REPLACE INTO overview_layouts (projectId, layout, revision, modified) VALUES (?, ?, ?, ?)').run(projectId ?? COMMON, JSON.stringify(checked.layout), next, new Date(at).toISOString());
        return { ok: true, revision: next };
      })
      .immediate();
  }

  /** The project shows the common layout again. */
  reset(projectId: string): void {
    this.#db.prepare<[string]>('DELETE FROM overview_layouts WHERE projectId = ?').run(projectId);
  }

  /** What goes with a project that is deleted. */
  forget(projectId: string): void {
    this.reset(projectId);
  }

  #common(): SavedLayout {
    return { layout: DEFAULT_LAYOUT, revision: 0, ...this.#read(COMMON) };
  }

  #read(key: string): SavedLayout | { unreadable: true } | null {
    const row = this.#db.prepare<[string], { layout: string; revision: number }>('SELECT layout, revision FROM overview_layouts WHERE projectId = ?').get(key);
    if (!row) return null;
    const checked = checkLayout(parse(row.layout));
    if (checked.ok) return { layout: checked.layout, revision: row.revision };
    this.#warnOnce(key, checked.error);
    return { unreadable: true };
  }

  #warnOnce(key: string, error: string): void {
    if (this.#unreadable.has(key)) return;
    this.#unreadable.add(key);
    const name = key === COMMON ? 'the common layout' : `the layout of project ${key}`;
    this.#warn(`${name} cannot be read and is left out: ${error}`);
  }
}
