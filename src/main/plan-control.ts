// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// read_plan and update_plan (session-control-tools.ts): what read_plan answers
// of a project's plan, and the project a call is about.

import type { OpsResult } from './plan-store';

/** A phase (with its title and items), an item or a todo of a project's plan; `archivedAt` when it is in the archive. */
export interface PlanEntryView {
  id: string;
  title?: string;
  text?: string;
  done: boolean;
  archivedAt?: string | null;
  items?: PlanEntryView[];
}

/** What read_plan takes (session-control-tools.ts): the project, then what to read. */
export interface PlanReadOptions {
  project?: string;
  phases?: string[];
  todos?: boolean;
  archived?: boolean;
  everyProject?: boolean;
}

/**
 * What is active as an index, or only what the options ask for: a plan of
 * hundreds of phases must not fill the session that wants one of them.
 * `refuse` ends the call with a sentence for the agent.
 */
export function planView(project: { id: string; name: string }, { phases, todos }: { phases: PlanEntryView[]; todos: PlanEntryView[] }, { phases: wanted, todos: wantsTodos, archived: wantsArchive }: PlanReadOptions, refuse: (message: string) => never) {
  const head = { project: { id: project.id, name: project.name } };
  const archivedPhases = phases.filter((phase) => phase.archivedAt);
  const archivedTodos = todos.filter((todo) => todo.archivedAt);
  const openTodos = todos.filter((todo) => !todo.archivedAt && !todo.done);
  const textOf = ({ id, text }: PlanEntryView) => ({ id, text });
  if (!wanted && !wantsTodos && !wantsArchive) {
    return {
      ...head,
      phases: phases
        .filter((phase) => !phase.archivedAt)
        .map(({ id, title, done, items = [] }) => ({
          id,
          title,
          openItems: items.filter((item) => !item.done).length,
          totalItems: items.length,
          ...(done ? { done } : {}),
        })),
      openTodos: openTodos.length,
      archived: { phases: archivedPhases.length, todos: archivedTodos.length },
    };
  }
  return {
    ...head,
    ...(wanted
      ? {
          phases: wanted.map((id) => {
            const phase = phases.find((entry) => entry.id === id) || refuse(`There is no phase ${id} in this plan. read_plan without options gives the ids of the active ones.`);
            return {
              id,
              title: phase.title,
              done: phase.done,
              ...(phase.archivedAt ? { archived: true } : {}),
              items: (phase.items || []).map(({ id: itemId, text, done }) => ({ id: itemId, text, done })),
            };
          }),
        }
      : {}),
    ...(wantsTodos ? { todos: openTodos.map(textOf) } : {}),
    ...(wantsArchive ? { archived: { phases: archivedPhases.map(({ id, title, done }) => ({ id, title, done })), todos: archivedTodos.map(textOf) } } : {}),
  };
}

// --- read_plan and update_plan: the plan of a project, the calling session's own unless the agent names another (plan-store.ts) ---

/** What the plan's tools use of the projects' plans (projects.js planTools). */
export interface PlanTools {
  read(projectId: string): { ok: true; phases: PlanEntryView[]; todos: PlanEntryView[] } | { error: string };
  /** The changes as they came: plan-store.ts checks each one. `sessionId` is the session, or the app outside Axiboard, that makes them; null for neither. */
  applyOps(projectId: string, ops: Record<string, unknown>[], sessionId: string | null): OpsResult;
}

interface NamedProject {
  id: string;
  name: string;
  status?: string;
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
function opOf(change: Record<string, unknown>): Record<string, unknown> {
  const op: Record<string, unknown> = Object.fromEntries(Object.entries(change).filter(([, value]) => value !== null && value !== undefined));
  if (op.after === '') op.after = null;
  return op;
}

export function createPlanControl({ plans, listProjects, projectOf, refuse }: PlanControlDeps) {
  /** The project an agent named (by id, or by name), or the caller's own. */
  function planProject(callerId: string, given: string | undefined): NamedProject {
    if (given === undefined) return projectOf(callerId) || refuse('This session is not in a project. Name one with "project" (list_projects lists them).');
    const rows = listProjects();
    return rows.find((project) => project.id === given) || rows.find((project) => sameName(project.name, given)) || refuse(`No project named "${given}".`);
  }

  /** The index of each plan that has something in it. A plan that cannot be read is left out, not the others with it. */
  function readEveryPlan({ project, phases, todos, archived }: PlanReadOptions) {
    const tools = plans ?? refuse(NO_PLANS);
    if (project !== undefined || phases || todos || archived) refuse('With "everyProject", read_plan gives only the index. Ask for the rest one project at a time.');
    return listProjects()
      .filter(({ status }) => status !== 'done')
      .flatMap((row) => {
        const plan = tools.read(row.id);
        return 'error' in plan || !(plan.phases.length || plan.todos.length) ? [] : [planView(row, plan, {}, refuse)];
      });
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

  return { readPlan, readEveryPlan, updatePlan };
}
