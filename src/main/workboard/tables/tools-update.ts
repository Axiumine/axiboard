// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// update_tables: the ops of a call become one batch of changes to a table, all or none. Taking much away waits for the
// user's yes.
import type { TableDef } from '../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../shared/src/workboard/data/ops';
import { isSourceId } from '../../../../shared/src/workboard/data/sources';
import { LIMITS } from '../../../../shared/src/workboard/limits';
import { fail, only, record, word, type Args } from '../tools-args';
import { ask, logged, type Question, type TableCall } from './tools-access';
import { createdDef, translate, type Translating } from './tools-ops';

const DELETE_WINDOW_MS = 10 * 60 * 1000;

const newId = (): string => crypto.randomUUID().slice(0, 10);

function translated(def: TableDef, ops: readonly unknown[]): Translating {
  const run: Translating = { def, newId, ops: [], added: [] };
  translate(run, ops);
  return run;
}

const countOf = (ops: readonly TableOp[], kind: TableOp['op']): number => ops.filter((op) => op.op === kind).length;

const WORDS: Readonly<Record<string, string>> = { add: 'added', set: 'changed', delete: 'deleted', restore: 'restored', put_property: 'properties set', delete_property: 'properties deleted', put_view: 'views set', delete_view: 'views deleted', rename: 'renamed' };

const summaryOf = (name: string, ops: readonly TableOp[]): string =>
  `${Object.entries(WORDS)
    .flatMap(([kind, word]) => {
      const count = countOf(ops, kind as TableOp['op']);
      return count > 0 ? [[count, word].join(' ')] : [];
    })
    .join(', ')} in the table ${name}`;

function create(call: TableCall, ops: readonly unknown[]) {
  const first = record(ops[0], 'ops[0]');
  const { def, ops: rest, added } = translated(createdDef(first, newId), ops.slice(1));
  if (rest.some((op) => op.op !== 'add' && op.op !== 'put_property' && op.op !== 'put_view')) fail('With "create", the other ops can only add properties, views and records.');
  const records = rest.flatMap((op) => (op.op === 'add' ? [{ id: op.id, values: op.values }] : []));
  const id = call.tables.store.create(call.projectId, def, records);
  const summary = `Made the table ${def.name} with ${records.length} records`;
  logged(call, call.tables.store.noteTable(call.projectId, id, call.by, { table: 'made', summary }), summary);
  return { table: def.name, id, done: summary, ...(added.length > 0 && { added }) };
}

async function removeTable(call: TableCall, tableId: string) {
  const { name } = call.tables.store.def(call.projectId, tableId);
  await ask(call, { title: 'Delete a whole table of the Workboard?', table: name, what: 'The table and its records. It can be had back for 30 days.' });
  call.tables.store.remove(call.projectId, tableId);
  const summary = `Deleted the table ${name}`;
  logged(call, call.tables.store.noteTable(call.projectId, tableId, call.by, { table: 'removed', summary }), summary);
  return { done: summary };
}

function restoreTable({ tables, projectId }: TableCall, given: string) {
  const { removed } = tables.list(projectId);
  const found = removed.find(({ id, name }) => id === given || name.toLowerCase() === given.toLowerCase()) ?? fail(`No deleted table "${given}".`);
  tables.store.restore(projectId, found.id);
  return { done: `Restored the table ${found.name}`, id: found.id };
}

/** What the user is asked before the call goes on; null when it needs no yes. */
function question(call: TableCall, tableId: string, def: TableDef, ops: readonly TableOp[]): Question | null {
  const dropped = ops.flatMap((op) => (op.op === 'delete_property' ? [def.properties.find((property) => property.id === op.id)?.name ?? op.id] : []));
  if (dropped.length > 0) return { title: 'Delete a property of a table?', table: def.name, what: `The property ${dropped.join(', ')}, with its values in every record.` };
  const now = countOf(ops, 'delete');
  const earlier = call.tables.store.removedBy(tableId, call.callerId, new Date(Date.now() - DELETE_WINDOW_MS));
  if (now === 0 || earlier + now <= LIMITS.freeDeletes) return null;
  const also = earlier > 0 ? `, after ${earlier} in the last ten minutes` : '';
  return { title: `Delete ${now} records from a table?`, table: def.name, what: `${now} records${also}. They can be had back for 30 days.` };
}

async function change(call: TableCall, tableId: string, given: readonly unknown[]) {
  const { tables, projectId, by } = call;
  let def = tables.store.def(projectId, tableId);
  let run = translated(def, given);
  const needs = question(call, tableId, def, run.ops);
  if (needs) {
    await ask(call, needs);
    // Read again on the table as it is once the user answered.
    def = tables.store.def(projectId, tableId);
    run = translated(def, given);
  }
  const summary = summaryOf(def.name, run.ops);
  const answer = tables.store.change({ projectId, tableId, ops: run.ops, by, stale: 'refuse', summary });
  if (!answer.ok) return fail(answer.error);
  if (answer.changeId !== undefined) logged(call, answer.changeId, summary);
  return { table: def.name, done: summary, ...(run.added.length > 0 && { added: run.added }) };
}

function opsOf(value: unknown): unknown[] {
  return Array.isArray(value) && value.length > 0 && value.length <= LIMITS.ops ? (value as unknown[]) : fail(`"ops" must be a list of 1 to ${LIMITS.ops} ops.`);
}

export async function updateTables(call: TableCall, args: Args): Promise<Record<string, unknown>> {
  only(args, ['table', 'ops'], 'update_tables, which changes your own project only,');
  const ops = opsOf(args['ops']);
  const first = record(ops[0], 'ops[0]');
  if (first['create'] !== undefined) return create(call, ops);
  const given = word(args['table'], '"table"');
  if (first['restore_table'] === true) return restoreTable(call, given);
  const tableId = call.tables.named(call.projectId, given);
  if (isSourceId(tableId)) return fail('This is read from Axiboard, not a table: the plan and the todos are changed with update_plan, and the others where they are.');
  return first['delete_table'] === true ? removeTable(call, tableId) : change(call, tableId, ops);
}
