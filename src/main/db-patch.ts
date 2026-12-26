// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A change to some columns of one row of the database (db.ts).

import type Database from 'better-sqlite3';

/** The table a patch changes, and the columns it may. */
export interface PatchTarget {
  table: string;
  allowed: readonly string[];
}

// Only whitelisted columns can change; the patch is applied with one UPDATE so
// callers cannot rename `id`, `slug` or `root` by accident.
export function updatePatch(db: Database.Database, { table, allowed }: PatchTarget, id: string, patch: Record<string, unknown>): number {
  const sets: string[] = [];
  const values: unknown[] = [];
  for (const key of allowed) {
    if (!(key in patch)) continue;
    sets.push(`${key} = ?`);
    let value = patch[key];
    if (key === 'sharedBranch' || key === 'starred') value = value ? 1 : 0;
    values.push(value === undefined ? null : value);
  }
  if (!sets.length) return 0;
  values.push(id);
  return db.prepare(`UPDATE ${table} SET ${sets.join(', ')} WHERE id = ?`).run(...values).changes;
}
