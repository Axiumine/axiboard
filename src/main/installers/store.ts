// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The installers of the Commands palette in the database. The app's own entries
// are not copied here: they are read from default-installers.json, so a newer
// app brings its new ones and its new words. A row has an entry the user added,
// or what they made of one of the app's: changed, or deleted. Restoring the
// defaults deletes those rows. Beside them, how the last run in the background
// of each entry ended (runner.ts).
import type Database from 'better-sqlite3';
import { randomUUID } from 'node:crypto';
import { installers as PACKED } from '../../common/installers/default-installers.json';
import { adoptCategory, checkInstaller, urlKey } from '../../common/installers/model';
import type { Installer, InstallerFields, InstallerOrigin } from '../../common/installers/model';
import type { InstallerRun } from '../../common/installers/state';
import type { InstallerStoreLike, InstallerStoreOptions, Saved } from './types';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS installers (
    id TEXT PRIMARY KEY,
    url TEXT NOT NULL,
    description TEXT NOT NULL,
    category TEXT NOT NULL,
    deleted INTEGER NOT NULL DEFAULT 0,
    createdAt INTEGER NOT NULL,
    updatedAt INTEGER NOT NULL
  );
  CREATE TABLE IF NOT EXISTS installer_runs (
    installerId TEXT PRIMARY KEY,
    status TEXT NOT NULL,
    cli TEXT NOT NULL,
    folder TEXT NOT NULL,
    summary TEXT NOT NULL,
    startedAt INTEGER NOT NULL,
    endedAt INTEGER
  );
`;

interface InstallerRow extends InstallerFields {
  id: string;
  deleted: number;
}

function prepareAll(db: Database.Database) {
  return {
    rows: db.prepare<[], InstallerRow>('SELECT id, url, description, category, deleted FROM installers ORDER BY createdAt, rowid'),
    save: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO installers (id, url, description, category, deleted, createdAt, updatedAt)
      VALUES (@id, @url, @description, @category, @deleted, @at, @at)
      ON CONFLICT(id) DO UPDATE SET url = @url, description = @description, category = @category, deleted = @deleted, updatedAt = @at
    `),
    remove: db.prepare<[string]>('DELETE FROM installers WHERE id = ?'),
    runs: db.prepare<[], InstallerRun & { installerId: string }>('SELECT installerId, status, cli, folder, summary, startedAt, endedAt FROM installer_runs'),
    setRun: db.prepare<[Record<string, unknown>]>(`
      INSERT OR REPLACE INTO installer_runs (installerId, status, cli, folder, summary, startedAt, endedAt)
      VALUES (@id, @status, @cli, @folder, @summary, @startedAt, @endedAt)
    `),
    interrupt: db.prepare<[number]>("UPDATE installer_runs SET status = 'interrupted', endedAt = ? WHERE status IN ('waiting', 'running')"),
    removeRun: db.prepare<[string]>('DELETE FROM installer_runs WHERE installerId = ?'),
  };
}

const entryOf = ({ id, url, description, category }: InstallerRow, origin: InstallerOrigin): Installer => ({ id, origin, url, description, category });

class InstallerStore implements InstallerStoreLike {
  readonly #db: Database.Database;
  readonly #stmts: ReturnType<typeof prepareAll>;
  /** The app's entries by id, in the order of the JSON. */
  readonly #defaults: ReadonlyMap<string, Installer>;
  readonly #newId: () => string;
  readonly #now: () => number;

  constructor(db: Database.Database, { defaults = PACKED, newId = randomUUID, now = Date.now }: InstallerStoreOptions = {}) {
    db.exec(SCHEMA);
    this.#db = db;
    this.#stmts = prepareAll(db);
    this.#defaults = new Map(defaults.map((fields) => [`default:${urlKey(fields.url)}`, fields] as const).map(([id, fields]) => [id, { id, origin: 'default', ...fields }]));
    this.#newId = newId;
    this.#now = now;
  }

  /** The app's entries as the user left them, then the user's. One of the app's that the user had added before it is the user's. */
  list(): Installer[] {
    const own = this.own();
    const taken = new Set(own.map(({ url }) => urlKey(url)));
    const rows = new Map(this.#stmts.rows.all().map((row) => [row.id, row]));
    const packed = [...this.#defaults.values()].flatMap((entry) => {
      const row = rows.get(entry.id);
      if (row?.deleted) return [];
      return row ? [entryOf(row, 'changed')] : [entry];
    });
    return [...packed.filter(({ url }) => !taken.has(urlKey(url))), ...own];
  }

  /** What the user added, and what they changed of an entry the app no longer has. */
  own(): Installer[] {
    return this.#stmts.rows
      .all()
      .filter((row) => !row.deleted && !this.#defaults.has(row.id))
      .map((row) => entryOf(row, 'own'));
  }

  changedDefaults(): number {
    return this.#stmts.rows.all().filter((row) => this.#defaults.has(row.id)).length;
  }

  /** Adds an entry (no id) or changes one. */
  save(id: string | null, fields: unknown): Saved {
    const checked = checkInstaller(fields);
    if (!checked.ok) return checked;
    const list = this.list();
    if (id !== null && !list.some((entry) => entry.id === id)) return { ok: false, error: 'This entry is not in the list any more.' };
    const others = list.filter((entry) => entry.id !== id);
    const key = urlKey(checked.fields.url);
    if (others.some(({ url }) => urlKey(url) === key)) return { ok: false, error: 'This link is already in the list.' };
    const saved = id ?? this.#newId();
    this.#write(saved, checked.fields, others);
    return { ok: true, id: saved };
  }

  /** Adds entries already checked against the list (common/installers/list-file.ts). */
  addAll(entries: readonly InstallerFields[]): void {
    this.#db
      .transaction(() => {
        for (const fields of entries) this.#write(this.#newId(), fields, this.list());
      })
      .immediate(); // it reads before it writes
  }

  /** Deletes an entry and what is known of its last run. One of the app's leaves a row that says so. */
  remove(id: string): boolean {
    const entry = this.list().find((known) => known.id === id);
    if (!entry) return false;
    this.#db.transaction(() => {
      if (this.#defaults.has(id)) this.#stmts.save.run({ ...entry, deleted: 1, at: this.#now() });
      else this.#stmts.remove.run(id);
      this.#stmts.removeRun.run(id);
    })();
    return true;
  }

  /** The app's entries are back as it brings them; the user's stay. */
  restoreDefaults(): void {
    this.#db.transaction(() => {
      for (const id of this.#defaults.keys()) this.#stmts.remove.run(id);
    })();
  }

  runs(): Record<string, InstallerRun> {
    return Object.fromEntries(this.#stmts.runs.all().map(({ installerId, ...run }) => [installerId, run]));
  }

  setRun(id: string, run: InstallerRun): void {
    this.#stmts.setRun.run({ id, ...run });
  }

  /** When the app starts, what was running or waiting its turn ended with the last one. Not for a second app that only hands over to the first. */
  interruptRuns(): void {
    this.#stmts.interrupt.run(this.#now());
  }

  #write(id: string, fields: InstallerFields, others: readonly InstallerFields[]): void {
    this.#stmts.save.run({ ...fields, id, category: adoptCategory(fields.category, others), deleted: 0, at: this.#now() });
  }
}

Object.assign(module, { exports: { InstallerStore } }); // module.exports itself would be untyped (`any`)
