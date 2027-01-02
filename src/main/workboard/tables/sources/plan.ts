// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The plan and the todos of a project as tables. They are read from the plan's own store, and every change goes back
// through its operations: nothing is kept here.
import type { TableChangeAnswer } from '../../../../../shared/src/workboard/data/answers';
import type { TableRecord, View } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { COLORS } from '../../../../../shared/src/workboard/colors';
import { fieldsOf } from '../../../../common/unknown-values';
import type { PlanOp } from '../../../plan-store';
import { planOpsOf, planUndo } from './plan-moves';
import { optionsOf, recordsOf, sourceDef, type Row, type Source, type SourceRead } from './source';

interface Entry {
  id: string;
  text: string;
  done: boolean;
  createdAt?: string;
}
interface Phase {
  id: string;
  title: string;
  items: readonly Entry[];
  archivedAt?: string | null;
}
/** What is read of a project's plan, and changed there (projects-plan.ts). */
export interface PlanDeps {
  read(projectId: string): unknown;
  apply(projectId: string, ops: PlanOp[]): unknown;
}
interface Plan {
  phases: readonly Phase[];
  todos: readonly Entry[];
  notice?: string;
}

/** The plan as the store has it. One that is still in its files has no ids to change it by. */
function planOf(deps: PlanDeps, projectId: string): Plan {
  const found = fieldsOf(deps.read(projectId));
  const empty = { phases: [], todos: [] };
  if (typeof found['error'] === 'string') return { ...empty, notice: found['error'] };
  if (found['store'] !== 'db') return { ...empty, notice: 'The plan of this project is still in its files: open the Plan tab.' };
  return { phases: fieldsOf(found['plan'])['phases'] as Phase[], todos: found['todos'] as Entry[] };
}

/** A phase that was finished a moment ago stays on the board, with what was just ticked. */
const STILL_SHOWN_MS = 24 * 60 * 60 * 1000;
const STATUS = optionsOf([
  ['todo', 'To do', 'gray'],
  ['done', 'Done', 'green'],
]).map((option) => ({ ...option, group: option.id as 'todo' | 'done' }));

const LIST_VIEW: View = { id: 'list', name: 'List', type: 'list' };
const STATUS_VIEW: View = { id: 'status', name: 'Board by status', type: 'board', group: 'status' };
const hidden = ['status'];

const own = [
  { id: 'title', name: 'Name', type: 'title' },
  { id: 'done', name: 'Done', type: 'checkbox' },
  { id: 'status', name: 'Status', type: 'status', options: STATUS },
];

const rowOf = ({ id, text, done }: Entry, phase?: string): Row => ({ id, values: { title: text, done, status: done ? 'done' : 'todo', phase } });

const isShown = (phase: Phase): boolean => !phase.archivedAt || Date.now() - Date.parse(phase.archivedAt) < STILL_SHOWN_MS;

function planTable(deps: PlanDeps, projectId: string): SourceRead {
  const found = planOf(deps, projectId);
  const phases = found.phases.filter(isShown);
  const options = phases.map(({ id, title }, index) => ({ id, name: title, color: COLORS[index % COLORS.length] ?? 'gray' }));
  const views: View[] = [{ id: 'phases', name: 'Board by phase', type: 'board', group: 'phase', hidden: [...hidden, 'done', 'phase'] }, STATUS_VIEW, { ...LIST_VIEW, group: 'phase', hidden }];
  const records = recordsOf(phases.flatMap((phase) => phase.items.map((item) => rowOf(item, phase.id))));
  return { def: sourceDef('axiboard:plan', [...own, { id: 'phase', name: 'Phase', type: 'select', options }], views), records, ...(found.notice !== undefined && { notice: found.notice }) };
}

function todoTable(deps: PlanDeps, projectId: string): SourceRead {
  const { todos, notice } = planOf(deps, projectId);
  const views: View[] = [{ ...LIST_VIEW, hidden }, STATUS_VIEW, { id: 'table', name: 'Table', type: 'table', hidden }];
  return { def: sourceDef('axiboard:todos', own, views), records: recordsOf(todos.map((todo) => rowOf(todo))), ...(notice !== undefined && { notice }) };
}

interface Kind {
  kind: 'plan' | 'todos';
  table: (deps: PlanDeps, projectId: string) => SourceRead;
}

/** The records the plan has after its changes, added ones with the ids it gave them. */
function change(deps: PlanDeps, { kind, table }: Kind, projectId: string, ops: readonly TableOp[]): TableChangeAnswer {
  const before: TableRecord[] = table(deps, projectId).records;
  const planOps = ops.flatMap((op) => planOpsOf({ records: before, kind }, op));
  if (planOps.length === 0) return { ok: true, rev: 0, undo: [], stale: [] };
  const result = fieldsOf(deps.apply(projectId, planOps));
  if (typeof result['error'] === 'string') return { ok: false, error: result['error'] };
  return { ok: true, rev: 0, undo: planUndo(table(deps, projectId).records, before, ops, (result['ids'] ?? {}) as Record<string, string>), stale: [] };
}

function planSourceOf(deps: PlanDeps, kind: Kind): Source {
  const id = kind.kind === 'plan' ? ('axiboard:plan' as const) : ('axiboard:todos' as const);
  return {
    id,
    read: (projectId) => kind.table(deps, projectId),
    count: (projectId) => kind.table(deps, projectId).records.length,
    change: (projectId, ops) => change(deps, kind, projectId, ops),
  };
}

export const planSources = (deps: PlanDeps): Source[] => [planSourceOf(deps, { kind: 'plan', table: planTable }), planSourceOf(deps, { kind: 'todos', table: todoTable })];
