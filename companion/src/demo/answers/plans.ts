// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { Phase, PlanChange, PlanItem, ProjectPlan } from '@axiboard/shared/remote/dto';

import type { DemoPlan } from '../sample/plans';
import { HOME } from '../sample/projects';
import type { Answers, DemoContext } from '../types';
import type { DemoWorld } from '../world';

// Plans and todos, which can be ticked, added to, moved and deleted, and the plan files of the Plans tab.

const counted = (phases: Phase[]): Phase[] =>
  phases.map((phase) => {
    const ticked = phase.items.filter((item) => item.done).length;
    return { ...phase, ticked, done: phase.items.length > 0 && ticked === phase.items.length };
  });

function planOf(world: DemoWorld, id: string): ProjectPlan {
  const plan = world.plans[id] ?? { phases: [], todos: [] };
  const phases = counted(plan.phases);
  const done = phases.filter((p) => p.done).length;
  return {
    plan: { phases, done, total: phases.length, next: phases.find((p) => !p.done) ?? null },
    todos: plan.todos,
    planPath: '',
    trackerPath: '',
    todosPath: '',
    hasPlan: phases.length > 0,
    hasTracker: phases.length > 0,
    hasTodos: plan.todos.length > 0,
    store: 'db',
  };
}

type Row = PlanItem | Phase;
/** What was deleted from each plan, and where it was. */
const gone = new WeakMap<DemoPlan, { row: Row; list: Row[]; at: number }[]>();

const lists = (plan: DemoPlan): Row[][] => [plan.phases, plan.todos, ...plan.phases.map((p) => p.items)];

function restore(plan: DemoPlan, id: string | undefined): boolean {
  const last = gone.get(plan)?.findLast(({ row }) => row.id === id);
  last?.list.splice(last.at, 0, last.row);
  return !!last;
}

/** After the one named, first for null, last when it is left out. */
function move(list: Row[], row: Row, after: string | null | undefined): void {
  list.splice(list.indexOf(row), 1);
  list.splice(after === undefined ? list.length : list.findIndex(({ id }) => id === after) + 1, 0, row);
}

/** One change to one entry that is there; false for one the demo does not make. */
function change(plan: DemoPlan, { op, done, text, after }: PlanChange, { list, row }: { list: Row[]; row: Row }): boolean {
  if (op === 'set_done') row.done = !!done;
  else if (op === 'set_text') Object.assign(row, 'title' in row ? { title: text } : { text });
  else if (op === 'move') move(list, row, after);
  else if (op === 'delete') {
    gone.set(plan, [...(gone.get(plan) ?? []), { row, list, at: list.indexOf(row) }]);
    list.splice(list.indexOf(row), 1);
  } else return false;
  return true;
}

/** One change to one plan; false for one the demo does not make. */
function apply(plan: DemoPlan, asked: PlanChange, id: string): boolean {
  const added = { id, line: 0, text: asked.text ?? '', done: false };
  if (asked.op === 'add_todo') return !!plan.todos.push(added);
  if (asked.op === 'add_item') return !!plan.phases.find((p) => p.id === asked.phase)?.items.push(added);
  if (asked.op === 'add_phase') return !!plan.phases.push({ ...added, title: added.text, headingDone: null, items: [], ticked: 0 });
  if (asked.op === 'restore') return restore(plan, asked.id);
  const list = lists(plan).find((rows) => rows.some((row) => row.id === asked.id));
  const row = list?.find((one) => one.id === asked.id);
  return !!list && !!row && change(plan, asked, { list, row });
}

function applyOps({ world, emit }: DemoContext, [id, changes]: any[]) {
  const plan = (world.plans[id] ??= { phases: [], todos: [] });
  const ids: Record<string, string> = {};
  let ok = true;
  for (const change of changes as PlanChange[]) {
    const made = `demo-plan-${++world.seq}`;
    const phase = change.phase && ids[change.phase] ? ids[change.phase] : change.phase;
    ok = apply(plan, { ...change, phase }, made) && ok;
    if (change.ref) ids[change.ref] = made;
  }
  emit('project-plan-changed', id);
  return ok ? { ok, ids, plan: planOf(world, id) } : { error: 'Not in the demo' };
}

const PLAN_FILES = [
  { filename: 'offline-maps.md', title: 'Offline maps', projectId: 'trail', projectName: 'Trail Notes', sessionId: 'demo-offline-maps', hours: 3 },
  { filename: 'order-form.md', title: 'Cake order form', projectId: 'bakery', projectName: 'Bakery Website', sessionId: 'demo-order-form', hours: 30 },
];

/** A path as the demo's files hold it: the folder, then the path inside it. */
function locate(world: DemoWorld, [path]: any[]) {
  const wanted = String(path).replace(/^~(?=\/)/, HOME);
  const root = Object.keys(world.files).find((folder) => wanted.startsWith(`${folder}/`));
  const relativePath = root ? wanted.slice(root.length + 1) : '';
  if (!root || world.files[root][relativePath] === undefined) return { error: 'No such file in the demo' };
  return { root, relativePath, type: 'file' };
}

export const PLANS: Answers = {
  'get-project-plan': ({ world }, [id]) => planOf(world, id),
  'apply-plan-ops': applyOps,
  'get-plans': ({ world }) => PLAN_FILES.map(({ hours, ...plan }) => ({ ...plan, modified: new Date(world.now - hours * 3_600_000).toISOString(), created: new Date(world.now - hours * 7_200_000).toISOString() })),
  'locate-file': ({ world }, params) => locate(world, params),
  'list-schedules': ({ world }) => world.projects.flatMap((p) => p.schedules),
  'list-project-tasks': () => ({
    tasks: [
      { label: 'dev', run: null },
      { label: 'test', run: null },
    ],
    error: null,
    hasTaskFile: true,
  }),
};
