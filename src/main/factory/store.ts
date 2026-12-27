// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The software factory in the database: its jobs (as JSON, with the columns the
// queries need), the events of each job, the settings of each project and the
// work items marked for the factory. The tables are the factory's own, made when
// the store is built. A row whose JSON no longer parses is left out, never thrown.
import type Database from 'better-sqlite3';
import { normalizeFactorySettings } from '../../common/factory/settings';
import type { FactoryJob, FactorySettings } from '../../common/factory/types';
import { fieldsOf } from '../../common/unknown-values';

const SCHEMA = `
  CREATE TABLE IF NOT EXISTS factory_jobs (
    projectId TEXT NOT NULL,
    id TEXT NOT NULL,
    seq INTEGER NOT NULL,
    stage TEXT NOT NULL,
    data TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (projectId, id)
  );
  CREATE INDEX IF NOT EXISTS factory_jobs_seq ON factory_jobs (projectId, seq);
  CREATE TABLE IF NOT EXISTS factory_events (
    projectId TEXT NOT NULL,
    jobId TEXT NOT NULL,
    at TEXT NOT NULL,
    kind TEXT NOT NULL,
    data TEXT NOT NULL
  );
  CREATE INDEX IF NOT EXISTS factory_events_job ON factory_events (projectId, jobId);
  CREATE TABLE IF NOT EXISTS factory_settings (
    projectId TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS factory_marks (
    projectId TEXT NOT NULL,
    itemKey TEXT NOT NULL,
    at TEXT NOT NULL,
    PRIMARY KEY (projectId, itemKey)
  );
  CREATE TABLE IF NOT EXISTS factory_known (
    projectId TEXT NOT NULL,
    itemKey TEXT NOT NULL,
    seq INTEGER NOT NULL,
    PRIMARY KEY (projectId, itemKey)
  );
  CREATE TABLE IF NOT EXISTS factory_notes (
    projectId TEXT NOT NULL,
    key TEXT NOT NULL,
    data TEXT NOT NULL,
    updatedAt TEXT NOT NULL,
    PRIMARY KEY (projectId, key)
  );
  CREATE TABLE IF NOT EXISTS factory_quota (
    key TEXT PRIMARY KEY,
    data TEXT NOT NULL,
    updatedAt TEXT NOT NULL
  );
`;

export interface FactoryEvent {
  at: string;
  kind: string;
  data: unknown;
}

export interface FactoryStoreOptions {
  now?: () => Date;
}

function prepareAll(db: Database.Database) {
  return {
    jobs: db.prepare<[string], { data: string }>('SELECT data FROM factory_jobs WHERE projectId = ? ORDER BY seq'),
    job: db.prepare<[string, string], { data: string }>('SELECT data FROM factory_jobs WHERE projectId = ? AND id = ?'),
    saveJob: db.prepare<[Record<string, unknown>]>(`
      INSERT INTO factory_jobs (projectId, id, seq, stage, data, updatedAt)
      VALUES (@projectId, @id, @seq, @stage, @data, @updatedAt)
      ON CONFLICT(projectId, id) DO UPDATE SET seq = @seq, stage = @stage, data = @data, updatedAt = @updatedAt
    `),
    maxSeq: db.prepare<[string, string], { seq: number }>(`
      SELECT COALESCE(MAX(seq), 0) AS seq FROM (
        SELECT seq FROM factory_jobs WHERE projectId = ? UNION ALL SELECT seq FROM factory_known WHERE projectId = ?)`),
    deleteJob: db.prepare<[string, string]>('DELETE FROM factory_jobs WHERE projectId = ? AND id = ?'),
    deleteEvents: db.prepare<[string, string]>('DELETE FROM factory_events WHERE projectId = ? AND jobId = ?'),
    know: db.prepare<[string, string, number]>(`
      INSERT INTO factory_known (projectId, itemKey, seq) VALUES (?, ?, ?) ON CONFLICT(projectId, itemKey) DO UPDATE SET seq = MAX(seq, excluded.seq)`),
    known: db.prepare<[string], { itemKey: string }>('SELECT itemKey FROM factory_known WHERE projectId = ? ORDER BY itemKey'),
    addEvent: db.prepare<[string, string, string, string, string]>('INSERT INTO factory_events (projectId, jobId, at, kind, data) VALUES (?, ?, ?, ?, ?)'),
    events: db.prepare<[string, string, number], { at: string; kind: string; data: string }>('SELECT at, kind, data FROM factory_events WHERE projectId = ? AND jobId = ? ORDER BY rowid DESC LIMIT ?'),
    settings: db.prepare<[string], { data: string }>('SELECT data FROM factory_settings WHERE projectId = ?'),
    saveSettings: db.prepare<[string, string, string]>(`
      INSERT INTO factory_settings (projectId, data, updatedAt) VALUES (?, ?, ?)
      ON CONFLICT(projectId) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt
    `),
    marks: db.prepare<[string], { itemKey: string }>('SELECT itemKey FROM factory_marks WHERE projectId = ? ORDER BY itemKey'),
    mark: db.prepare<[string, string, string]>('INSERT OR REPLACE INTO factory_marks (projectId, itemKey, at) VALUES (?, ?, ?)'),
    forget: ['factory_jobs', 'factory_events', 'factory_settings', 'factory_marks', 'factory_known', 'factory_notes'].map((table) => db.prepare<[string]>(`DELETE FROM ${table} WHERE projectId = ?`)),
    unmark: db.prepare<[string, string]>('DELETE FROM factory_marks WHERE projectId = ? AND itemKey = ?'),
    quota: db.prepare<[string], { data: string }>('SELECT data FROM factory_quota WHERE key = ?'),
    note: db.prepare<[string, string], { data: string }>('SELECT data FROM factory_notes WHERE projectId = ? AND key = ?'),
    saveNote: db.prepare<[string, string, string, string]>(`
      INSERT INTO factory_notes (projectId, key, data, updatedAt) VALUES (?, ?, ?, ?)
      ON CONFLICT(projectId, key) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt
    `),
    dropNote: db.prepare<[string, string]>('DELETE FROM factory_notes WHERE projectId = ? AND key = ?'),
    saveQuota: db.prepare<[string, string, string]>(`
      INSERT INTO factory_quota (key, data, updatedAt) VALUES (?, ?, ?)
      ON CONFLICT(key) DO UPDATE SET data = excluded.data, updatedAt = excluded.updatedAt
    `),
  };
}

/** The value of a JSON text, or undefined when it does not parse. */
function parse(text: string): unknown {
  try {
    return JSON.parse(text);
  } catch {
    return undefined;
  }
}

// A row's JSON is the app's own writing (saveJob): it is read as what was written, not checked field by field.
const readJob: (data: string) => FactoryJob | null = JSON.parse;

/** The job a row holds, or null when its JSON is damaged. */
function jobOf(row: { data: string }): FactoryJob | null {
  try {
    const job = readJob(row.data);
    return typeof job === 'object' ? job : null;
  } catch {
    return null;
  }
}

type Deleted = Pick<FactoryJob, 'id' | 'seq' | 'item'>;

export class FactoryStore {
  readonly #stmts: ReturnType<typeof prepareAll>;
  readonly #now: () => Date;
  readonly #deleteJobs: (projectId: string, jobs: readonly Deleted[]) => void;

  constructor(db: Database.Database, { now = () => new Date() }: FactoryStoreOptions = {}) {
    db.exec(SCHEMA);
    this.#stmts = prepareAll(db);
    this.#now = now;
    this.#deleteJobs = db.transaction((projectId: string, jobs: readonly Deleted[]) => {
      for (const job of jobs) this.#deleteJob(projectId, job);
    });
  }

  /** The jobs of a project, oldest first. */
  listJobs(projectId: string): FactoryJob[] {
    return this.#stmts.jobs.all(projectId).flatMap((row) => {
      const job = jobOf(row);
      return job ? [job] : [];
    });
  }

  getJob(projectId: string, jobId: string): FactoryJob | null {
    const row = this.#stmts.job.get(projectId, jobId);
    return row ? jobOf(row) : null;
  }

  saveJob(job: FactoryJob): void {
    this.#stmts.saveJob.run({ projectId: job.projectId, id: job.id, seq: job.seq, stage: job.stage, data: JSON.stringify(job), updatedAt: job.updatedAt });
  }

  /** The number of the next job of a project: one after the highest there ever was, 1 when there was none. */
  nextSeq(projectId: string): number {
    return Number(fieldsOf(this.#stmts.maxSeq.get(projectId, projectId)).seq) + 1;
  }

  /**
   * Deletes some jobs, with their events. Their work items stay known: the autopilot does not start again what was merged or
   * rejected, and no other job gets their number (its branch is named after it).
   */
  deleteJobs(projectId: string, jobs: readonly Deleted[]): void {
    this.#deleteJobs(projectId, jobs);
  }

  #deleteJob(projectId: string, { id, seq, item }: Deleted): void {
    this.#stmts.know.run(projectId, item.key, seq);
    this.#stmts.deleteEvents.run(projectId, id);
    this.#stmts.deleteJob.run(projectId, id);
  }

  /** The keys of the work items whose jobs were deleted. */
  knownItems(projectId: string): string[] {
    return this.#stmts.known.all(projectId).map(({ itemKey }) => itemKey);
  }

  addEvent(projectId: string, jobId: string, kind: string, data: unknown): void {
    this.#stmts.addEvent.run(projectId, jobId, this.#now().toISOString(), kind, JSON.stringify(data ?? null));
  }

  /** The last `limit` events of a job, the newest last. */
  events(projectId: string, jobId: string, limit = 100): FactoryEvent[] {
    return this.#stmts.events
      .all(projectId, jobId, limit)
      .reverse()
      .map(({ at, kind, data }) => ({ at, kind, data: parse(data) ?? null }));
  }

  settings(projectId: string): FactorySettings {
    const row = this.#stmts.settings.get(projectId);
    return normalizeFactorySettings(row ? parse(row.data) : undefined);
  }

  saveSettings(projectId: string, settings: FactorySettings): void {
    this.#stmts.saveSettings.run(projectId, JSON.stringify(normalizeFactorySettings(settings)), this.#now().toISOString());
  }

  /** The keys of the work items marked for the factory, sorted. */
  marks(projectId: string): string[] {
    return this.#stmts.marks.all(projectId).map(({ itemKey }) => itemKey);
  }

  setMark(projectId: string, key: string, on: boolean): void {
    // eslint-disable-next-line sonarjs/no-selector-parameter -- the contract of the store is setMark(projectId, key, on): the engine and the IPC call it so
    if (on) this.#stmts.mark.run(projectId, key, this.#now().toISOString());
    else this.#stmts.unmark.run(projectId, key);
  }

  /** Deletes all there is of a project; its jobs' files are job-files.ts's. */
  forgetProject(projectId: string): void {
    for (const table of this.#stmts.forget) table.run(projectId);
  }

  /** The last good usage reading kept for an account (its config folder), as it was saved; undefined when there is none. */
  quotaReading(key: string): unknown {
    const row = this.#stmts.quota.get(key);
    return row ? parse(row.data) : undefined;
  }

  saveQuotaReading(key: string, reading: unknown): void {
    this.#stmts.saveQuota.run(key, JSON.stringify(reading), this.#now().toISOString());
  }

  /** What the engine noted for a project under `key` (what the checks said of its base branch, what a day cost), as it was saved; undefined when there is none. */
  note(projectId: string, key: string): unknown {
    const row = this.#stmts.note.get(projectId, key);
    return row ? parse(row.data) : undefined;
  }

  /** Keeps a note of a project across restarts; null takes it away. */
  saveNote(projectId: string, key: string, note: unknown): void {
    if (note === null) this.#stmts.dropNote.run(projectId, key);
    else this.#stmts.saveNote.run(projectId, key, JSON.stringify(note), this.#now().toISOString());
  }

  /** How many jobs left the queue (`startedAt`) at or after `iso`; a job that never left it is not counted. */
  startedSince(projectId: string, iso: string): number {
    return this.listJobs(projectId).filter((job) => job.startedAt !== undefined && job.startedAt >= iso).length;
  }
}
