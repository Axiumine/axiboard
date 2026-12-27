// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan of a project, as the parts of the projects reach it (projects.ts).
//
// Since 1.5 the plan is in the database (plan-store.ts): every change is one
// transaction, so sessions that change the plan at once no longer lose each
// other's changes. A project made with an older Axiboard has them in plan.md,
// plan-tracker.md and todos.md until plan-migration.ts moves them, once, with
// a backup: at startup (migrateAllPlans, before the briefs get the new rules),
// and whenever the watchers are refreshed (a folder that was not there comes
// back). While a move has failed, the page reads the files and changes nothing.

import { createPlanStore, type PlanStore } from './plan-store';
import { createPlanMigration, PLAN_FILES, type PlanFile, type PlanMigration } from './plan-migration';
import { hasPlanTables } from './plan-tables';
import { state } from './projects-state';
import { shown } from './projects-fs';
import type { ProjectRow, ProjectsDb } from './projects-types';

export const TRACKER_FILE = 'plan-tracker.md';
export const TODOS_FILE = 'todos.md';
export const PLAN_FILE_BY_KIND: Record<string, string | undefined> = { plan: TRACKER_FILE, todos: TODOS_FILE };
export const STRAGGLER_FILES = new Set<string>(PLAN_FILES);
export const isPlanFile = (name: string): name is PlanFile => STRAGGLER_FILES.has(name);

// The sessions already named once as still writing the plan files.
const stragglerSessions = new Set<string>();

function toldStraggler(projectId: string, { file, sessionId }: { file: PlanFile; sessionId: string | null }): void {
  state.planCtx?.send?.('project-plan-changed', projectId);
  if (!sessionId || stragglerSessions.has(sessionId)) return;
  stragglerSessions.add(sessionId);
  state.planCtx?.send?.('project-plan-straggler', projectId, { file, sessionId });
}

/** The store and the move, made by init() from a db that has the plan tables. */
export function startPlans(planDb: ProjectsDb): void {
  if (!hasPlanTables(planDb)) {
    state.planStore = null;
    state.planMigration = null;
    return;
  }
  state.planStore = createPlanStore({ db: planDb, onChange: (id) => state.planCtx?.send?.('project-plan-changed', id) });
  state.planMigration = createPlanMigration({
    db: planDb,
    store: state.planStore,
    log: state.log,
    onStraggler: toldStraggler,
  });
}

export interface PlanParts {
  project: ProjectRow;
  store: PlanStore;
  migration: PlanMigration;
}

/**
 * A project left in its files because its folder was not there at startup (an
 * unmounted drive) moves as soon as the folder is back: the first time its plan
 * is read or changed. One whose move failed waits for the Plan tab's Retry.
 */
function movedIfDue(project: ProjectRow, migration: PlanMigration): ProjectRow {
  if (project.planStore === 'db' || migration.errorOf(project.id)) return project;
  let row = project;
  if (migration.migrateProject(project).ok) {
    row = state.db.getProject(project.id) || project;
    state.planCtx?.send?.('project-plan-changed', project.id);
  }
  return row;
}

/** The project, the store and the move, or the error for the page. */
export function planParts(projectId: unknown): PlanParts | { error: string } {
  const project = state.db.getProject(shown(projectId || ''));
  if (!project) return { error: 'Project not found' };
  const { planStore: store, planMigration: migration } = state;
  if (!store || !migration) return { error: 'The plan is not available.' };
  return { project: movedIfDue(project, migration), store, migration };
}

/** The parts, only for a project whose plan is in the database. */
export function planInDb(projectId: unknown): PlanParts | { error: string } {
  const parts = planParts(projectId);
  if ('error' in parts) return parts;
  if (parts.project.planStore !== 'db') {
    const why = parts.migration.errorOf(parts.project.id);
    const detail = why ? `: ${why}` : '';
    return { error: `The plan of this project is still in its files and is not changed here${detail}. Retry the move from the Plan tab.` };
  }
  return parts;
}
