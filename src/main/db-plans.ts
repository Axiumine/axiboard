// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plans of the database (db.ts, plan-store.ts): their entries, the text of 1.6, the files they were read from, and
// the links to the sessions that worked on them.

import type Database from 'better-sqlite3';
import { rekeyPlanMarks } from './plan-marks';
import type { Statements } from './db-statements';
import type { PlanLinkInput, PlanLinkRow } from './db-types';
import type { PlanDocRevisionRow, PlanDocRow, PlanEntryPatch, PlanEntryRow, PlanImportInput, PlanImportRow } from './plan-types';

const PLAN_REVISIONS_KEPT = 50;

const PLAN_ENTRY_PATCH_KEYS = ['text', 'done', 'position', 'phaseId', 'deletedAt', 'archivedAt', 'doneAt', 'doneBy', 'updatedAt', 'updatedBy'] as const;

/** `a = ?, b = ?` for the columns of an UPDATE. */
const assignments = (keys: readonly string[]): string => keys.map((key) => `${key} = ?`).join(', ');

export function planLinkStore(db: Database.Database, stmts: Statements) {
  function insertPlanLink(row: PlanLinkInput): void {
    stmts.planLinkInsert.run(row.projectId, row.file, row.itemText, row.sessionId, row.kind, row.at || new Date().toISOString(), row.entryId || null);
  }

  function listPlanLinks(projectId: string): PlanLinkRow[] {
    return stmts.planLinksByProject.all(projectId);
  }

  /** A session that started under a temporary id keeps its links, and what it closed, once the real id is known. */
  function rekeyPlanLinks(fromId: string, toId: string): number {
    return stmts.planLinksRekey.run(toId, fromId).changes + rekeyPlanMarks(db, fromId, toId);
  }

  return { insertPlanLink, listPlanLinks, rekeyPlanLinks };
}

export function planDocStore(db: Database.Database, stmts: Statements) {
  function getPlanDoc(projectId: string): PlanDocRow | null {
    return stmts.planDocGet.get(projectId) || null;
  }

  /** The text, and the same text as one of the last versions; older ones go. */
  const savePlanDocTx = db.transaction((row: PlanDocRow) => {
    stmts.planDocUpsert.run(row);
    stmts.planRevisionInsert.run(row.projectId, row.revision, row.body, row.updatedAt || new Date().toISOString(), row.updatedBy);
    stmts.planRevisionsPrune.run(row.projectId, row.revision - PLAN_REVISIONS_KEPT);
  });

  function savePlanDoc(row: PlanDocRow): void {
    savePlanDocTx(row);
  }

  function listPlanDocRevisions(projectId: string, limit: number): PlanDocRevisionRow[] {
    return stmts.planRevisionsList.all(projectId, limit);
  }

  return { getPlanDoc, savePlanDoc, listPlanDocRevisions };
}

export function planEntryStore(db: Database.Database, stmts: Statements) {
  function listPlanEntries(projectId: string): PlanEntryRow[] {
    return stmts.planEntriesList.all(projectId);
  }

  function insertPlanEntry(row: PlanEntryRow): void {
    stmts.planEntryInsert.run(row);
  }

  function updatePlanEntry(id: string, patch: PlanEntryPatch): number {
    const keys = PLAN_ENTRY_PATCH_KEYS.filter((key) => key in patch);
    if (!keys.length) return 0;
    const values = keys.map((key) => patch[key] ?? null);
    return db.prepare(`UPDATE plan_entries SET ${assignments(keys)} WHERE id = ?`).run(...values, id).changes;
  }

  function insertPlanImport(row: PlanImportInput): number {
    return Number(stmts.planImportInsert.run(row).lastInsertRowid);
  }

  function listPlanImports(projectId: string): PlanImportRow[] {
    return stmts.planImportsList.all(projectId);
  }

  function updatePlanImport(id: number, patch: { kind?: string; backupPath?: string | null; revision?: number | null }): number {
    const keys = (['kind', 'backupPath', 'revision'] as const).filter((key) => key in patch);
    if (!keys.length) return 0;
    const values = keys.map((key) => patch[key] ?? null);
    return db.prepare(`UPDATE plan_imports SET ${assignments(keys)} WHERE id = ?`).run(...values, id).changes;
  }

  function setProjectPlanStore(projectId: string, store: string): void {
    stmts.projectPlanStoreSet.run(store, projectId);
  }

  /** fn as one transaction, taken before reading (a nested call is a savepoint of the outer one). */
  function planTransaction<T>(fn: () => T): T {
    return db.inTransaction ? db.transaction(fn)() : db.transaction(fn).immediate();
  }

  return { listPlanEntries, insertPlanEntry, updatePlanEntry, insertPlanImport, listPlanImports, updatePlanImport, setProjectPlanStore, planTransaction };
}
