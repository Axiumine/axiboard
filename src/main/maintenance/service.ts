// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the database is compacted: when the user asks (Settings › Application),
// and by itself when the app quits, if enough of the file holds nothing. Once a
// week the parts of the search index are merged, a step at a time: what it still
// keeps of old texts then counts as room that can be given back.
import type Database from 'better-sqlite3';
import type { CompactResult, DatabaseState } from '../../../shared/src/maintenance-types';
import { fieldsOf } from '../../common/unknown-values';
import { compact, isWorthCompacting, MB, sizeOf, spaceOf } from './compact';
import { startHolding, takeHeld } from './held-writes';
import type { MaintenanceJob, MaintenanceResult } from './jobs';

export interface MaintenanceDeps {
  database: Database.Database;
  /** The indexing worker: it does the long work, and holds the database open. */
  indexer: { maintain(job: MaintenanceJob): Promise<MaintenanceResult>; close(): Promise<unknown> };
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
  /** Tells the pages that the room the database takes, or what is done about it, changed. */
  changed: () => void;
  /** The app quits for an update, or because the computer goes off: nobody waits for it. */
  isHurried: () => boolean;
  log: { info(...args: unknown[]): void; error(...args: unknown[]): void };
  now?: () => number;
}

/** What is remembered between one start and the next. */
interface Kept {
  mergedAt?: number;
  /** How long this computer took for each MB there was to keep, the last time. */
  msPerMb?: number;
}

export type CompactAnswer = CompactResult | { error: string };

const KEY = 'databaseMaintenance';
const WEEK_MS = 7 * 24 * 60 * 60 * 1000;
/** The main process waits this long to write while the worker compacts, where it would otherwise fail. */
const PATIENT_MS = 10 * 60 * 1000;
/** A quit is not held for longer than this. */
const QUIT_MS = 10_000;
/** Of a computer that never compacted: slower than most. */
const MS_PER_MB = 30;
/** A file smaller than this says little of how long a large one takes. */
const TELLING_BYTES = 20 * MB;

const textOf = ({ before, after }: CompactResult): string => `${Math.round(before / MB)} MB, now ${Math.round(after / MB)} MB`;

export class DatabaseMaintenance {
  readonly #deps: MaintenanceDeps;
  #running: Promise<CompactAnswer> | null = null;

  constructor(deps: MaintenanceDeps) {
    this.#deps = deps;
  }

  state(): DatabaseState {
    return { ...spaceOf(this.#deps.database), compacting: this.#running !== null };
  }

  /** Compacts the database now; asked again meanwhile, it is the same work. */
  compactNow(): Promise<CompactAnswer> {
    this.#running ??= this.#compact().finally(() => {
      this.#running = null;
      this.#deps.changed();
    });
    this.#deps.changed();
    return this.#running;
  }

  /** Merges the search index when a week has passed since the last time. */
  async mergeWhenDue(): Promise<void> {
    const now = (this.#deps.now ?? Date.now)();
    const { mergedAt = 0 } = this.#kept();
    if (now - mergedAt < WEEK_MS) return;
    const result = await this.#deps.indexer.maintain({ kind: 'merge-search' });
    if ('error' in result) this.#deps.log.error('[database] could not merge the search index', result.error);
    else this.#keep({ mergedAt: now });
  }

  /** The last thing before the database is closed. It never throws: the app quits all the same. */
  beforeClosing(): void {
    if (!this.#running) {
      this.#compactLast();
      return;
    }
    // The worker is at it: what was held waits for its end, as long as a quit may be held.
    this.#deps.database.pragma(`busy_timeout = ${QUIT_MS}`);
    this.#writeHeld();
  }

  #compactLast(): void {
    const { database, indexer, isHurried, log } = this.#deps;
    try {
      const size = sizeOf(database);
      const { msPerMb = MS_PER_MB } = this.#kept();
      const expectedMs = ((size.bytes - size.freeBytes) / MB) * msPerMb;
      if (isHurried() || !isWorthCompacting(size) || expectedMs > QUIT_MS) return;
      void indexer.close();
      const started = Date.now();
      this.#noteCompacted({ ...compact(database), ms: Date.now() - started });
    } catch (err) {
      log.error('[database] was not compacted', err);
    }
  }

  async #compact(): Promise<CompactAnswer> {
    const { database, indexer, log } = this.#deps;
    const usual = Number(database.pragma('busy_timeout', { simple: true }));
    database.pragma(`busy_timeout = ${PATIENT_MS}`);
    startHolding();
    try {
      const result = await indexer.maintain({ kind: 'compact' });
      if ('compacted' in result) return this.#noteCompacted(result.compacted);
      const error = String(fieldsOf(result).error);
      log.error('[database] was not compacted', error);
      return { error };
    } finally {
      database.pragma(`busy_timeout = ${usual}`);
      this.#writeHeld();
    }
  }

  /** What was held while the database was compacted, in one transaction: it waits for its turn to write once. */
  #writeHeld(): void {
    const { database, log } = this.#deps;
    const writes = takeHeld();
    if (!writes.length) return;
    const attempt = (work: () => void): void => {
      try {
        work();
      } catch (err) {
        log.error('[database] a write held while it was compacted was not done', err);
      }
    };
    attempt(() => {
      database
        .transaction(() => {
          writes.forEach(attempt);
        })
        .immediate();
    });
  }

  #noteCompacted({ ms, ...sizes }: CompactResult & { ms: number }): CompactResult {
    if (sizes.after >= TELLING_BYTES) this.#keep({ msPerMb: ms / (sizes.after / MB) });
    this.#deps.log.info(`[database] compacted in ${ms} ms: it took ${textOf(sizes)}`);
    return sizes;
  }

  #kept(): Kept {
    return this.#deps.getSetting(KEY) ?? {};
  }

  #keep(changes: Kept): void {
    this.#deps.setSetting(KEY, { ...this.#kept(), ...changes });
  }
}
