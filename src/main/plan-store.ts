// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's plan in the database: its phases with their items (what
// plan-tracker.md held) and its todos (todos.md). The plan has no free text:
// what plan.md held went into the project's note (plan-migration.ts).
//
// Every change is one transaction of db.ts, made in the main process, the only
// writer: two sessions that change the plan at once both keep their change,
// which files could not promise. The Plan tab, a phone and the sessions' tools
// (read_plan, update_plan) all come here.
//
// What the page and a phone read keeps the shape it had when the plan was in
// files (ProjectPlan of shared/src/remote/dto.ts): the line of an entry is its
// line in the Markdown plan-serializer writes for the plan, so a phone that
// names an item by its line still finds it, with the text it saw there.
//
// What is done goes into the archive: a phase that becomes done (with its
// items) and a ticked todo get an `archivedAt`, and lose it when they are open
// again. The archive is the same rows, so ids, links and the lines above hold;
// the snapshot has it all, and who reads the plan (the window, read_plan)
// leaves the archive out unless it was asked for.

import crypto from 'crypto';
import { applyOp, PlanError, settle, startRun, type PlanOp } from './plan-store-apply';
import { createPlanText } from './plan-store-text';
import { entryAt, markdownOf, snapshotOf, type PlanSnapshot } from './plan-store-view';
import type { PlanDb } from './plan-types';

export { MAX_ENTRY_TEXT, PlanError } from './plan-store-apply';
export type { PlanOp } from './plan-store-apply';
export type { PlanItemView, PhaseView, PlanArchiveCounts, PlanView, PlanSnapshot } from './plan-store-view';

/** The most changes in one update_plan call or apply-plan-ops. */
export const MAX_OPS = 200;

export type OpsResult =
  | { ok: true; changed: boolean; ids: Record<string, string>; created: string[]; previous: Record<string, string> }
  | { ok: false; error: string };

export interface PlanStoreDeps {
  db: PlanDb;
  now?: () => string;
  newId?: () => string;
  /** Told after a change was made, outside its transaction. */
  onChange?: (projectId: string) => void;
}

/** Line ends as \n: a text written on Windows still matches a piece an agent gives with \n. */
export function toLf(text: string): string {
  return text.replace(/\r\n?/g, '\n');
}

/** The changes of one call: what to change, who does, and whether the text is limited. */
interface Changes { projectId: string; ops: PlanOp[]; by: string | null; limits: boolean }

function runOps({ db, now, newId, onChange }: Required<PlanStoreDeps>, { projectId, ops, by, limits }: Changes): OpsResult {
  let result: OpsResult;
  try {
    result = db.planTransaction((): OpsResult => {
      const run = startRun({ db, projectId, by, limits, stamp: now(), newId });
      for (const op of ops) applyOp(run, op);
      settle(run);
      return { ok: true, changed: run.changed, ids: run.refs, created: run.created, previous: run.previous };
    });
  } catch (err) {
    if (err instanceof PlanError) return { ok: false, error: err.message };
    throw err;
  }
  if (result.ok && result.changed) onChange(projectId);
  return result;
}

export function createPlanStore({ db, now = () => new Date().toISOString(), newId = () => crypto.randomUUID(), onChange = () => {} }: PlanStoreDeps) {
  const deps = { db, now, newId, onChange };
  const { readText, clearText, revisions } = createPlanText(db, now);

  function snapshot(projectId: string): PlanSnapshot {
    return snapshotOf(db.listPlanEntries(projectId));
  }

  /** The id of the entry on a line of the tracker ('plan') or the todos ('todos'), as snapshot numbers them. */
  function entryAtLine(projectId: string, kind: string, line: number): string | null {
    return entryAt(snapshot(projectId), kind, line);
  }

  /** The Markdown of the tracker and the todos, as the files were before the plan moved into the database. */
  function markdown(projectId: string, projectName: string): Record<'plan-tracker.md' | 'todos.md', string> {
    return markdownOf(snapshot(projectId), projectName);
  }

  // --- Phases, items and todos ---

  /** Changes made in one transaction: all of them, or none. What a person, an agent or a phone sends. */
  function applyOps(projectId: string, ops: PlanOp[], by: string | null = null): OpsResult {
    if (!Array.isArray(ops) || !ops.length) return { ok: false, error: 'There is nothing to change.' };
    if (ops.length > MAX_OPS) return { ok: false, error: `At most ${MAX_OPS} changes at a time.` };
    return runOps(deps, { projectId, ops, by, limits: true });
  }

  /**
   * The same, for what plan-migration.ts reads from the old files: any number
   * of changes and any length of text, still in one transaction (with the
   * caller's, when it has one) and with one set of refs.
   */
  function importOps(projectId: string, ops: PlanOp[], by: string | null = null): OpsResult {
    if (!Array.isArray(ops) || !ops.length) return { ok: true, changed: false, ids: {}, created: [], previous: {} };
    return runOps(deps, { projectId, ops, by, limits: false });
  }

  return { readText, clearText, snapshot, entryAtLine, markdown, applyOps, importOps, revisions };
}

export type PlanStore = ReturnType<typeof createPlanStore>;
