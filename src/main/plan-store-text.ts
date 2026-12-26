// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The free text of a plan (plan-store.ts), as 1.6 kept it.

import type { PlanDb } from './plan-types';

export function createPlanText(db: PlanDb, now: () => string) {
  /** The text 1.6 kept and its revision; an empty text at revision 0 when none was written. */
  function readText(projectId: string): { body: string; revision: number } {
    const doc = db.getPlanDoc(projectId);
    return { body: doc?.body ?? '', revision: doc?.revision ?? 0 };
  }

  // --- The text of 1.6 ---
  // 1.6 kept a free text besides the phases (what plan.md held). The plan is
  // now its phases, items and todos only: plan-migration.ts moves a text that
  // is left into the project's note, then empties it here. Nothing else
  // writes it.

  /** Emptied, as a new version: the text it had stays among the last versions (plan_doc_revisions). */
  function clearText(projectId: string, by: string | null = null): number {
    return db.planTransaction(() => {
      const revision = readText(projectId).revision + 1;
      db.savePlanDoc({ projectId, body: '', revision, updatedAt: now(), updatedBy: by });
      return revision;
    });
  }

  /** The last versions of the text, newest first. */
  function revisions(projectId: string, limit = 50) {
    return db.listPlanDocRevisions(projectId, limit);
  }

  return { readText, clearText, revisions };
}
