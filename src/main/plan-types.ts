// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of a project's plan as db.ts keeps them (plan_docs, plan_entries,
// plan_imports) and what plan-store.ts needs of the database. Before 1.5 the
// plan lived in plan.md, plan-tracker.md and todos.md in the project folder;
// plan-migration.ts moves them here once, with a backup of the files.

/** A phase of the tracker, an item of a phase, or a todo. */
export type PlanEntryKind = 'phase' | 'item' | 'todo';

/** Where a project's plan is: still in its files (not moved yet, or the move failed), or in the database. */
export type PlanStoreKind = 'files' | 'db';

/** The plan's own text (what plan.md held), with a revision that grows by one at each change. */
export interface PlanDocRow {
  projectId: string;
  body: string;
  revision: number;
  updatedAt: string | null;
  /** The session that made the change, null for the user. */
  updatedBy: string | null;
}

/** One of the last versions of the plan's text. */
export interface PlanDocRevisionRow {
  revision: number;
  body: string;
  at: string;
  by: string | null;
}

/** A phase, an item or a todo. A deleted one keeps its row (deletedAt) so it can be restored. */
export interface PlanEntryRow {
  id: string;
  projectId: string;
  kind: PlanEntryKind;
  /** The phase of an item; null for a phase and a todo. */
  phaseId: string | null;
  /** Its place among its siblings, from 0. */
  position: number;
  text: string;
  /** 1 or 0; null for a phase whose heading has no checkbox of its own. */
  done: number | null;
  createdAt: string;
  createdBy: string | null;
  updatedAt: string;
  updatedBy: string | null;
  deletedAt: string | null;
  /** When a phase or a todo went into the archive, null while it is active. An item has none: it goes with its phase. */
  archivedAt: string | null;
  /** When it was closed (plan-marks.ts), null while it is open and for what was closed before this was kept. */
  doneAt: string | null;
  /** The session that closed it, an app outside Axiboard ('client:<id>') or the factory; null for the user, and with no date. */
  doneBy: string | null;
}

export type PlanEntryPatch = Partial<Pick<PlanEntryRow, 'text' | 'done' | 'position' | 'phaseId' | 'deletedAt' | 'archivedAt' | 'doneAt' | 'doneBy' | 'updatedAt' | 'updatedBy'>>;

/**
 * A file read into the database: at the move ('migration'), or written by a
 * session after it ('straggler'); or the free text 1.6 kept, when it moved into
 * the note ('text'). 1.6 kept a plan.md written after the move over a changed
 * text as 'pending' until the user used or discarded it; one still pending is
 * moved into the note ('noted').
 */
export type PlanImportKind = 'migration' | 'straggler' | 'text' | 'pending' | 'used' | 'discarded' | 'noted';

export interface PlanImportRow {
  id: number;
  projectId: string;
  /** plan.md, plan-tracker.md or todos.md. */
  file: string;
  kind: PlanImportKind;
  importedAt: string;
  sha256: string;
  /** The file's whole text, as it was. */
  content: string;
  /** Where the file was copied or moved to, in the project folder. */
  backupPath: string | null;
  /** For plan.md: the revision of the plan's text right after the import. */
  revision: number | null;
}

export type PlanImportInput = Omit<PlanImportRow, 'id'>;

export interface PlanLinkInsert {
  projectId: string;
  file: string;
  itemText: string;
  sessionId: string;
  kind: string;
  at?: string | null;
  entryId?: string | null;
}

/** What plan-store.ts and plan-migration.ts use of db.ts. */
export interface PlanDb {
  getPlanDoc(projectId: string): PlanDocRow | null;
  /** Writes the text and keeps it as one of the last versions. */
  savePlanDoc(row: PlanDocRow): void;
  listPlanDocRevisions(projectId: string, limit: number): PlanDocRevisionRow[];
  /** Every entry of the project, the deleted ones too, by kind, phase and position. */
  listPlanEntries(projectId: string): PlanEntryRow[];
  insertPlanEntry(row: PlanEntryRow): void;
  updatePlanEntry(id: string, patch: PlanEntryPatch): number;
  insertPlanImport(row: PlanImportInput): number;
  listPlanImports(projectId: string): PlanImportRow[];
  updatePlanImport(id: number, patch: { kind?: PlanImportKind; backupPath?: string | null; revision?: number | null }): number;
  setProjectPlanStore(projectId: string, store: PlanStoreKind): void;
  insertPlanLink(row: PlanLinkInsert): void;
  /** Runs fn as one transaction (a nested call is part of the outer one). */
  planTransaction<T>(fn: () => T): T;
}
