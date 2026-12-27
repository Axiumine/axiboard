// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan for a phone (projects.ts).
//
// A phone of 1.5 or earlier changes a line of the tracker or the todos by its number,
// with the text it saw there (main.js remotePlanEdit), and may open the
// plan's files by their paths. Both keep working with the plan in the
// database: the line is looked up and checked in one go, so the change lands
// on the entry the phone saw, and the tracker and the todos are written out
// from the database, read only. The plan has no text: plan.md reads empty, and
// is not saved.

import path from 'path';
import { planLineText } from './remote-plan';
import { sha1Hex } from './project-files';
import type { PlanFile } from './plan-migration';
import { state } from './projects-state';
import { shown } from './projects-fs';
import { PLAN_FILE } from './projects-files';
import { isPlanFile, PLAN_FILE_BY_KIND, planInDb } from './projects-plan-state';
import { editPlanItem, setPlanItem, type PlanLine } from './projects-plan';

const PHONE_PLAN_CHANGED = 'The plan changed meanwhile. Pull to refresh and try again.';

/**
 * Tick ({ done }) or rewrite ({ text }) the entry on a line of the tracker
 * ('plan') or the todos ('todos'), only if that line still holds `expected`.
 * The answers are setPlanItem's and editPlanItem's.
 */
export function changeLine(projectId: string, { kind, lineNo, expected }: PlanLine, change: { done: boolean } | { text: unknown }) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const shot = parts.store.snapshot(parts.project.id);
  if (planLineText({ plan: shot.plan, todos: shot.todos }, kind, Number(lineNo)) !== expected) return { error: PHONE_PLAN_CHANGED };
  // Synchronous from the check to the change: nothing can move the line in between.
  return 'done' in change ? setPlanItem(projectId, { kind, lineNo }, change.done) : editPlanItem(projectId, { kind, lineNo }, change.text);
}

/** The plan file of a project whose plan is in the database, by its path: plan.md, plan-tracker.md or todos.md in the project folder. */
export function planFileAt(filePath: unknown): { projectId: string; name: PlanFile } | null {
  if (typeof filePath !== 'string' || !path.isAbsolute(filePath)) return null;
  const name = path.basename(filePath);
  if (!isPlanFile(name)) return null;
  const dir = path.resolve(path.dirname(filePath));
  const project = state.db.listProjects().find((row) => row.planStore === 'db' && path.resolve(row.root) === dir);
  return project ? { projectId: project.id, name } : null;
}

/**
 * A plan file as a phone reads one, with a version (the sha1 of the text, as
 * a file's), read only: the tracker and the todos written out from their
 * entries, and plan.md empty (the plan has no text).
 */
export function readPlanFile(projectId: string, name: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return { ok: false as const, error: parts.error };
  const file = shown(name);
  if (!isPlanFile(file)) return { ok: false as const, error: `Not a plan file: ${file}` };
  const content = file === PLAN_FILE ? '' : parts.store.markdown(parts.project.id, parts.project.name)[file];
  return { ok: true as const, content, version: sha1Hex(Buffer.from(content, 'utf8')), modified: 0, readOnly: true };
}

/** A phone's save of a plan file: refused, the plan is changed entry by entry (and has no text to save). */
export function savePlanFile(projectId: string, name: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return { ok: false as const, error: parts.error };
  if (name === PLAN_FILE) {
    return { ok: false as const, error: "Axiboard keeps no plan text any more: the plan is its phases and todos. Put this text in the project's note." };
  }
  return { ok: false as const, error: `${shown(name)} is written out from the plan in Axiboard and cannot be saved as text: change its entries in the plan instead.` };
}
