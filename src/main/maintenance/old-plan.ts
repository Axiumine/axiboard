// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The past of a project's plan (plan-store.ts), deleted for good: what went into
// the archive before a day, with the items of its phases, and what was deleted
// before then and could still be restored. Then what only they needed: which
// session did them, the plan files that were read into the database, and the old
// versions of its text. What is active is left as it is, with its links.
import type Database from 'better-sqlite3';
import type { OldData } from '../../../shared/src/maintenance-types';
import { present } from '../../common/present';

type Of = { projectId: string; before: string };

/** The phases and the todos that are old, then the items of those phases. */
const OLD = '(deletedAt < @before OR (deletedAt IS NULL AND archivedAt < @before))';
const OLD_IDS = `
  SELECT id FROM plan_entries WHERE projectId = @projectId
    AND (${OLD} OR phaseId IN (SELECT id FROM plan_entries WHERE projectId = @projectId AND kind = 'phase' AND ${OLD}))`;

const DELETIONS = [
  `DELETE FROM plan_links WHERE projectId = @projectId AND entryId IN (${OLD_IDS})`,
  `DELETE FROM plan_entries WHERE id IN (${OLD_IDS})`,
  // A link from before the plan was in the database names its entry by its text alone.
  `DELETE FROM plan_links WHERE projectId = @projectId AND at < @before
    AND NOT EXISTS (SELECT 1 FROM plan_entries e WHERE e.projectId = @projectId AND (e.id = plan_links.entryId OR (plan_links.entryId IS NULL AND e.text = plan_links.itemText)))`,
  "DELETE FROM plan_imports WHERE projectId = @projectId AND importedAt < @before AND kind <> 'pending'",
  `DELETE FROM plan_doc_revisions WHERE projectId = @projectId AND at < @before
    AND revision < (SELECT revision FROM plan_docs WHERE projectId = @projectId)`,
];

/** The phases and the todos in the archive since before a day. */
export function countOldPlan(db: Database.Database, of: Of): Pick<OldData, 'phases' | 'todos'> {
  const count = db
    .prepare<[Of], Pick<OldData, 'phases' | 'todos'>>(
      `
    SELECT COALESCE(SUM(kind = 'phase'), 0) AS phases, COALESCE(SUM(kind = 'todo'), 0) AS todos
    FROM plan_entries WHERE projectId = @projectId AND deletedAt IS NULL AND archivedAt < @before`,
    )
    .get(of);
  return present(count, 'count of the plan');
}

export function deleteOldPlan(db: Database.Database, of: Of): void {
  db.transaction(() => {
    for (const sql of DELETIONS) db.prepare<[Of]>(sql).run(of);
  })();
}
