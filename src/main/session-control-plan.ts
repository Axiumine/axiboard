// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_plan and update_plan (session-control.ts): the plan of a project, which
// is the calling session's own unless the agent names another (plan-store.ts).

import type { OpsResult, PlanOp } from './plan-store';
import { planView } from './session-control-tools';
import type { PlanEntryView, PlanReadOptions } from './session-control-tools';

/** What the plan's tools use of the projects' plans (projects.js planTools). */
export interface PlanTools {
  read(projectId: string): { ok: true; phases: PlanEntryView[]; todos: PlanEntryView[] } | { error: string };
  applyOps(projectId: string, ops: PlanOp[], sessionId: string): OpsResult;
}

interface NamedProject {
  id: string;
  name: string;
}

interface PlanControlDeps {
  plans: PlanTools | undefined;
  listProjects: () => NamedProject[];
  /** The project a session is in, or null. */
  projectOf: (sessionId: string) => NamedProject | null | undefined;
  /** Ends the call with a sentence for the agent. */
  refuse: (message: string) => never;
}

const NO_PLANS = "Axiboard cannot reach the projects' plans now.";

const sameName = (a: string, b: string): boolean => a.toLowerCase() === b.toLowerCase();

/** A change as plan-store.ts takes it: null is left out, and "after": "" is the first place. */
function opOf(change: Record<string, unknown>): PlanOp {
  const op: Record<string, unknown> = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== null && value !== undefined));
  if (op.after === '') op.after = null;
  return op as PlanOp;
}

export function createPlanControl({ plans, listProjects, projectOf, refuse }: PlanControlDeps) {
  /** The project an agent named (by id, or by name), or the caller's own. */
  function planProject(callerId: string, given: string | undefined): NamedProject {
    if (given === undefined) return projectOf(callerId) || refuse('This session is not in a project. Name one with "project" (list_projects lists them).');
    const rows = listProjects();
    return rows.find(project => project.id === given) || rows.find(project => sameName(project.name, given))
      || refuse(`No project named "${given}".`);
  }

  /** What is active as an index, or only what the options ask for (planView). */
  function readPlan(caller: { id: string }, options: PlanReadOptions) {
    const tools = plans ?? refuse(NO_PLANS);
    const project = planProject(caller.id, options.project);
    const plan = tools.read(project.id);
    return 'error' in plan ? refuse(plan.error) : planView(project, plan, options, refuse);
  }

  function updatePlan(caller: { id: string }, { project: given, changes }: { project?: string; changes: Record<string, unknown>[] }) {
    const tools = plans ?? refuse(NO_PLANS);
    const result = tools.applyOps(planProject(caller.id, given).id, changes.map(opOf), caller.id);
    return result.ok ? { changed: result.changed, added: result.created, refs: result.ids } : refuse(result.error);
  }

  return { readPlan, updatePlan };
}
