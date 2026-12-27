// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The room the database takes, and giving it back to the disk. SQLite keeps the
// pages of what is deleted for new data: the file grows and never shrinks until
// VACUUM writes it again. The index of the search keeps more than that: a text
// that was replaced leaves its words there until the parts of the index are
// merged, so they are merged first.
import type Database from 'better-sqlite3';
import path from 'node:path';
import type { CompactResult, DatabasePart, DatabaseSpace } from '../../../shared/src/maintenance-types';
import { present } from '../../common/present';
import { freeBytesOf } from '../disk-free';

export const MB = 1024 * 1024;
/** Less room than this is not worth writing the whole file again. */
const WORTH_BYTES = 50 * MB;
const WORTH_SHARE = 0.2;
/** VACUUM writes a copy of the file beside it, then the pages again in the -wal file. */
const ROOM_NEEDED = 2.2;
/** How many pages of the search index one step merges. */
const MERGE_PAGES = 500;

const PARTS: readonly (readonly [prefix: string, part: DatabasePart])[] = [
  ['search_', 'search'],
  ['session_', 'sessions'],
  ['cache_meta', 'sessions'],
  ['activity_', 'activity'],
  ['plan_', 'plans'],
  ['factory_', 'factory'],
];

const partOf = (table: string): DatabasePart => PARTS.find(([prefix]) => table.startsWith(prefix))?.[1] ?? 'other';

/** The size of the file, and how much of it holds nothing. */
export function sizeOf(db: Database.Database): Pick<DatabaseSpace, 'bytes' | 'freeBytes'> {
  const size = db
    .prepare<[], Pick<DatabaseSpace, 'bytes' | 'freeBytes'>>(
      `
    SELECT page_count * page_size AS bytes, freelist_count * page_size AS freeBytes
    FROM pragma_page_count, pragma_freelist_count, pragma_page_size`,
    )
    .get();
  return present(size, 'the size of the database');
}

/** The same with what fills it; an index counts with its table. */
export function spaceOf(db: Database.Database): DatabaseSpace {
  const tables = db
    .prepare<[], { name: string; bytes: number }>(
      `
    SELECT COALESCE(s.tbl_name, d.name) AS name, SUM(d.pgsize) AS bytes
    FROM dbstat d LEFT JOIN sqlite_schema s ON s.name = d.name WHERE d.aggregate = TRUE GROUP BY 1`,
    )
    .all();
  const parts = new Map<DatabasePart, number>();
  for (const { name, bytes } of tables) parts.set(partOf(name), (parts.get(partOf(name)) ?? 0) + bytes);
  return { ...sizeOf(db), parts: [...parts].map(([part, bytes]) => ({ part, bytes })).sort((a, b) => b.bytes - a.bytes) };
}

/** Whether enough of the file holds nothing to write it again. */
export function isWorthCompacting({ bytes, freeBytes }: Pick<DatabaseSpace, 'bytes' | 'freeBytes'>): boolean {
  return freeBytes >= WORTH_BYTES && freeBytes >= bytes * WORTH_SHARE;
}

/** Merges the search index a step at a time: other writes go between one step and the next. */
export async function mergeSearch(db: Database.Database, rest: () => Promise<unknown>, pages = MERGE_PAGES): Promise<void> {
  const merge = db.prepare<[number]>("INSERT INTO search_fts(search_fts, rank) VALUES ('merge', ?)");
  const changes = db.prepare<[], { n: number }>('SELECT total_changes() AS n');
  const written = (): number => present(changes.get(), 'the changes').n;
  // A negative count starts a merge of everything; the next ones go on with it until a step has nothing to write.
  merge.run(-pages);
  for (let before = -1, now = written(); now - before > 1;) {
    await rest();
    before = now;
    merge.run(pages);
    now = written();
  }
}

/** Writes the database again without what it no longer holds. It throws when the disk has no room for it, or SQLite refuses. */
export function compact(db: Database.Database, free: (dir: string) => number = freeBytesOf): CompactResult {
  const { bytes: before } = sizeOf(db);
  if (free(path.dirname(db.name)) < before * ROOM_NEEDED) {
    throw new Error(`The disk needs ${Math.ceil((before * ROOM_NEEDED) / MB)} MB free to compact the database.`);
  }
  db.exec("INSERT INTO search_fts(search_fts) VALUES ('optimize')");
  db.exec('VACUUM');
  // What VACUUM wrote is in the -wal file: the database shrinks once it is moved into it.
  db.pragma('wal_checkpoint(TRUNCATE)');
  return { before, after: sizeOf(db).bytes };
}
