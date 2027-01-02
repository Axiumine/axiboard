// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes of a board or a list of the plan, as the plan store's own (plan-store-apply.ts), and the way back from them.
import type { TableRecord, Values } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { valuesBetween } from '../../../../../shared/src/workboard/data/inverse';
import { between } from '../../../../../shared/src/workboard/order';
import type { PlanOp } from '../../../plan-store';
import { WorkboardError } from '../../error';

type Op<K extends TableOp['op']> = Extract<TableOp, { op: K }>;

/** The records of one list of the plan as they are shown: one phase, or the todos. */
export interface Lists {
  records: readonly TableRecord[];
  kind: 'plan' | 'todos';
}

const fail = (message: string): never => {
  throw new WorkboardError(message);
};

const textOf = (value: unknown): string => (typeof value === 'string' ? value : '');
const phaseOf = (record: TableRecord | undefined): string => textOf(record?.values['phase']);

/** Whether the change ticks or unticks, from either of the two properties that say it. */
function tickOf(values: Readonly<Record<string, unknown>>): boolean | undefined {
  if (typeof values['done'] === 'boolean') return values['done'];
  if (values['done'] === null) return false;
  return typeof values['status'] === 'string' ? values['status'] === 'done' : undefined;
}

/** The record before which the place of `order` is, in a list: what to put it after; null for the first place. */
function afterAt(list: readonly TableRecord[], id: string, order: string): string | null {
  return list.filter((other) => other.id !== id && other.order < order).at(-1)?.id ?? null;
}

function added({ records, kind }: Lists, { id, values, order }: Op<'add'>): PlanOp[] {
  const text = textOf(values['title']);
  const done = tickOf(values) === true;
  // With none said, an item goes in the last phase.
  const phase = textOf(values['phase']) || phaseOf(records.at(-1));
  const list = records.filter((record) => kind === 'todos' || phaseOf(record) === phase);
  const place = order === undefined ? {} : { after: afterAt(list, id, order) };
  if (kind === 'todos') return [{ op: 'add_todo', text, done, ref: id, ...place }];
  return phase ? [{ op: 'add_item', phase, text, done, ref: id, ...place }] : fail('Say in which phase the item goes.');
}

/** A move within a list, or to another phase. */
function moved({ records, kind }: Lists, { id, values = {}, order }: Op<'set'>, record: TableRecord): PlanOp[] {
  const given = values['phase'];
  const phase = typeof given === 'string' && given !== phaseOf(record) ? given : undefined;
  if (phase === undefined && (order === undefined || order === record.order)) return [];
  const list = records.filter((other) => kind === 'todos' || phaseOf(other) === (phase ?? phaseOf(record)));
  const after = order === undefined ? {} : { after: afterAt(list, id, order) };
  return [{ op: 'move', id, ...(phase !== undefined && { phase }), ...after }];
}

function changed(lists: Lists, op: Op<'set'>): PlanOp[] {
  const record = lists.records.find(({ id }) => id === op.id) ?? fail('This is not in the plan any more.');
  const values = op.values ?? {};
  const ops: PlanOp[] = [];
  if (typeof values['title'] === 'string' && values['title'] !== record.values['title']) ops.push({ op: 'set_text', id: op.id, text: values['title'] });
  const done = tickOf(values);
  if (done !== undefined && done !== (record.values['done'] === true)) ops.push({ op: 'set_done', id: op.id, done });
  return [...ops, ...moved(lists, op, record)];
}

/** The plan's changes for one change of the table. */
export function planOpsOf(lists: Lists, op: TableOp): PlanOp[] {
  if (op.op === 'add') return added(lists, op);
  if (op.op === 'set') return changed(lists, op);
  if (op.op === 'delete' || op.op === 'restore') return [{ op: op.op, id: op.id }];
  return fail('The properties and views of the plan are as Axiboard made them.');
}

/** An order that puts a record back after what it came after. */
function orderBack(now: readonly TableRecord[], was: readonly TableRecord[], record: TableRecord): string {
  const list = was.filter((other) => phaseOf(other) === phaseOf(record));
  const at = list.findIndex(({ id }) => id === record.id);
  const rest = now.filter(({ id }) => id !== record.id);
  const previous = rest.findIndex(({ id }) => id === list[at - 1]?.id);
  const next =
    previous >= 0
      ? previous + 1
      : Math.max(
          0,
          rest.findIndex((other) => phaseOf(other) === phaseOf(record)),
        );
  return between(rest[next - 1]?.order ?? '', rest[next]?.order ?? '');
}

function backOf(now: readonly TableRecord[], was: readonly TableRecord[], op: TableOp, ids: Readonly<Record<string, string>>): TableOp[] {
  if (op.op === 'add') return [{ op: 'delete', id: ids[op.id] ?? op.id }];
  if (op.op === 'delete') return [{ op: 'restore', id: op.id }];
  const record = was.find(({ id }) => 'id' in op && id === op.id);
  const current = now.find(({ id }) => id === record?.id);
  if (op.op !== 'set' || !record || !current) return [];
  const values: Values = record.values;
  const isMoved = op.order !== undefined || op.values?.['phase'] !== undefined;
  return [{ op: 'set', id: op.id, values: valuesBetween(current.values, values), ...(isMoved && { order: orderBack(now, was, record) }) }];
}

/** The changes that take these back, read on the records before and after them. */
export function planUndo(now: readonly TableRecord[], was: readonly TableRecord[], ops: readonly TableOp[], ids: Readonly<Record<string, string>>): TableOp[] {
  return ops.toReversed().flatMap((op) => backOf(now, was, op, ids));
}
