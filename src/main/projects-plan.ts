// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project as the Plan tab reads and changes it (projects.ts).
//
// What the page and a phone read keeps the shape it had (ProjectPlan): an
// entry's line is its line in the Markdown plan-serializer writes, which the
// line-based calls (set-plan-item, edit-plan-item) map back to the entry.

import fs from 'fs';
import path from 'path';
import * as planParser from '../../shared/src/plan-parser';
import { present } from '../common/present';
import type { PlanOp } from './plan-store';
import { state } from './projects-state';
import { readTextOrEmpty, shown } from './projects-fs';
import { PLAN_FILE } from './projects-files';
import { PLAN_FILE_BY_KIND, planInDb, planParts, TODOS_FILE, TRACKER_FILE, type PlanParts } from './projects-plan-state';
import type { ProjectRow } from './projects-types';

/** Move every project's plan files into the database that is not there yet (startup). */
export function migrateAllPlans() {
  if (!state.planMigration) return { migrated: [], failed: [], waiting: [] };
  return state.planMigration.migrateAll();
}

/** The Plan tab's Retry, after a move that failed. */
export function retryPlanMigration(projectId: unknown) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const result = parts.migration.migrateProject(parts.project);
  if (!result.ok) return { error: 'error' in result ? result.error : `The project folder is not there: ${parts.project.root}` };
  state.planCtx?.send?.('project-plan-changed', parts.project.id);
  return { ok: true, backupDir: result.backupDir };
}

interface PlanPaths {
  planPath: string;
  trackerPath: string;
  todosPath: string;
}

const planPaths = (project: ProjectRow): PlanPaths => ({
  planPath: path.join(project.root, PLAN_FILE),
  trackerPath: path.join(project.root, TRACKER_FILE),
  todosPath: path.join(project.root, TODOS_FILE),
});

/** Not moved yet: the files, read only. */
function planInFiles({ project, migration }: PlanParts, projectId: string) {
  const paths = planPaths(project);
  const plan = planParser.parsePlan(readTextOrEmpty(paths.trackerPath));
  return {
    ok: true,
    plan,
    todos: planParser.parseTodos(readTextOrEmpty(paths.todosPath)),
    links: state.db.listPlanLinks(projectId),
    ...paths,
    hasPlan: plan.total > 0,
    hasTracker: fs.existsSync(paths.trackerPath),
    hasTodos: fs.existsSync(paths.todosPath),
    store: 'files',
    migrationError: migration.errorOf(project.id),
    backupDir: null,
  };
}

/**
 * Everything the Plan tab shows: the phases and todos, the session links, and
 * the move's state. `hasPlan`: it has phases. With `archive` false, only the
 * active phases and todos (what the window asks for until the archive is
 * opened); the counts (`plan.done`, `plan.total`, `archive`) and the lines are
 * the same either way. Without it, all of them: a phone counts them itself.
 */
export function readProjectPlan(projectId: string, { archive = true }: { archive?: boolean } = {}) {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  const { project, store, migration } = parts;
  if (project.planStore !== 'db') return planInFiles(parts, projectId);
  const shot = store.snapshot(project.id);
  const shownEntries = <T extends { archivedAt?: string | null }>(entries: T[]) => (archive ? entries : entries.filter((entry) => !entry.archivedAt));
  return {
    ok: true,
    plan: { ...shot.plan, phases: shownEntries(shot.plan.phases) },
    todos: shownEntries(shot.todos),
    archive: shot.archive,
    links: state.db.listPlanLinks(projectId),
    ...planPaths(project),
    hasPlan: shot.plan.phases.length > 0,
    hasTracker: shot.plan.phases.length > 0,
    hasTodos: shot.todos.length > 0,
    store: 'db',
    datesSince: project.planDatesSince ?? null,
    migrationError: null,
    backupDir: migration.backupDir(project.id),
  };
}

/** A line of the tracker ('plan') or the todos ('todos'), with the text the caller saw on it, when it says. */
export interface PlanLine {
  kind: string;
  lineNo: unknown;
  expected?: unknown;
}

/** The text of an entry that is there. */
function entryText(parts: PlanParts, id: string): string {
  const shot = parts.store.snapshot(parts.project.id);
  const phase = shot.plan.phases.find((p) => p.id === id);
  if (phase) return phase.title;
  // The id is of an entry that is there: a phase, an item of one, or a todo.
  const item = shot.plan.phases.flatMap((p) => p.items).find((it) => it.id === id) || shot.todos.find((t) => t.id === id);
  return present(item, 'plan entry').text;
}

/**
 * The entry on a line, as readProjectPlan numbers them. With `expected`, only
 * if the line still holds it: a window that read the plan before it changed
 * does not change another entry.
 */
function entryAt(parts: PlanParts, { kind, lineNo, expected }: PlanLine): { id: string } | { error: string } {
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const id = parts.store.entryAtLine(parts.project.id, kind, Number(lineNo));
  if (!id) return { error: 'That line is not a checkbox' };
  if (expected !== undefined && expected !== null && entryText(parts, id) !== shown(expected).trim()) {
    return { error: 'The plan changed meanwhile. Read it again and try again.' };
  }
  return { id };
}

/** Tick or untick one line of the tracker ('plan') or the todos ('todos'): an item, or a phase's heading. */
export function setPlanItem(projectId: string, line: PlanLine, done: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  const at = entryAt(parts, line);
  if ('error' in at) return at;
  // A change of tick to an entry that is there cannot be refused.
  parts.store.applyOps(parts.project.id, [{ op: 'set_done', id: at.id, done: !!done }]);
  return { ok: true, text: entryText(parts, at.id) };
}

/** Rewrite the text of one line of the tracker ('plan') or the todos ('todos'). */
export function editPlanItem(projectId: string, line: PlanLine, text: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[line.kind]) return { error: `Unknown file: ${line.kind}` };
  if (!shown(text || '').trim()) return { error: 'Nothing to save' };
  const at = entryAt(parts, line);
  if ('error' in at) return at;
  const previous = entryText(parts, at.id);
  const result = parts.store.applyOps(parts.project.id, [{ op: 'set_text', id: at.id, text: shown(text) }]);
  if (!result.ok) return { error: result.error };
  return { ok: true, text: entryText(parts, at.id), previous };
}

/** A todo, or an item of the last active phase, or a phase of its own when there is none. */
function appendOp(kind: string, text: string, last: { id: string } | undefined): PlanOp {
  if (kind === 'todos') return { op: 'add_todo', text };
  if (last) return { op: 'add_item', phase: last.id, text };
  return { op: 'add_phase', text, done: false };
}

/**
 * Add an unticked todo ('todos'), or an item at the end of the tracker
 * ('plan'), as "- [ ] text" appended to the file used to.
 */
export function appendPlanItem(projectId: string, kind: string, text: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!PLAN_FILE_BY_KIND[kind]) return { error: `Unknown file: ${kind}` };
  const clean = shown(text || '').trim();
  if (!clean) return { error: 'Nothing to add' };
  const phases = parts.store.snapshot(parts.project.id).plan.phases.filter((phase) => !phase.archivedAt);
  const result = parts.store.applyOps(parts.project.id, [appendOp(kind, clean, phases.at(-1))]);
  return result.ok ? { ok: true } : { error: result.error };
}

/** The Plan tab's changes to the phases, items and todos (plan-store.ts PlanOp), all or none. */
export function applyPlanOps(projectId: string, ops: unknown) {
  const parts = planInDb(projectId);
  if ('error' in parts) return parts;
  if (!Array.isArray(ops)) return { error: 'The changes must be a list.' };
  const result = parts.store.applyOps(parts.project.id, ops as PlanOp[]);
  if (!result.ok) return { error: result.error };
  return { ok: true, ids: result.ids, created: result.created, plan: readProjectPlan(parts.project.id) };
}
