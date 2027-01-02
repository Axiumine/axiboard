// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// apply.ts — a batch of changes read on a table. Nothing is written: the answer has what the table and each record were and
// are, and who keeps them writes that.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isOrder } from '../order';
import { same } from '../same';
import { convertValue } from './convert';
import { DATA_LIMITS } from './model';
import type { Property, TableDef, TableRecord, Value, Values } from './model';
import type { KeptRecord, Patch, TableChanges, TableOp } from './ops';
import { orderAfter } from './order-keys';
import { checkDef, checkProperty } from './schema';
import { checkValue } from './values';

interface TableSource {
  def: TableDef;
  read: (id: string) => KeptRecord | null;
  /** All the records that are there, for a change of type. */
  all: () => readonly TableRecord[];
  /** The order of the last record, '' when there is none; and how many there are. */
  last: () => string;
  count: () => number;
}
interface TableBatch {
  ops: readonly TableOp[];
  /** What a stale change does: the batch is refused, or goes on without it. */
  stale: 'refuse' | 'skip';
  /** The agent that makes it, kept on what it adds. */
  by?: string | undefined;
}
type TableResult = { ok: true; changes: TableChanges; stale: string[] } | { ok: false; error: string; stale?: string[] };

interface Draft {
  start: KeptRecord | null;
  record: TableRecord;
  isDeleted: boolean;
}
interface Run {
  source: TableSource;
  batch: TableBatch;
  def: TableDef;
  drafts: Map<string, Draft>;
  stale: string[];
  last: string | null;
  count: number | null;
}

class Refused extends Error {}
const refuse = (message: string): never => {
  throw new Refused(message);
};

type Op<K extends TableOp['op']> = Extract<TableOp, { op: K }>;

const ID = /^[0-9A-Za-z_-]{1,64}$/;

function draftOf(run: Run, id: string): Draft {
  const known = run.drafts.get(id);
  if (known) return known;
  const start = run.source.read(id) ?? refuse(`There is no record ${id} in this table.`);
  return { start, record: start.record, isDeleted: start.isDeleted };
}

const without = (values: Values, id: string): Values => Object.fromEntries(Object.entries(values).filter(([name]) => name !== id));

/** The values with the changes in them, each looked at; null takes one away. */
function merged(run: Run, values: Values, patch: Patch): Values {
  let next = values;
  for (const [id, value] of Object.entries(patch)) {
    const property = run.def.properties.find((one) => one.id === id) ?? refuse(`There is no property ${id} in this table.`);
    const isTaken = value === null || value === '';
    const wrong = isTaken ? null : checkValue(property, value);
    if (wrong) refuse(wrong);
    next = isTaken ? without(next, id) : { ...next, [id]: value as Value };
  }
  return next;
}

function orderOf(given: string | undefined): string | undefined {
  if (given !== undefined && !isOrder(given)) refuse(`${String(given)} is not an order.`);
  return given;
}

function add(run: Run, { id, values, order }: Op<'add'>): void {
  if (!ID.test(id)) refuse(`${id} is not an id.`);
  if (run.drafts.has(id) || run.source.read(id)) refuse(`There is a record ${id} already.`);
  run.count = (run.count ?? run.source.count()) + 1;
  if (run.count > DATA_LIMITS.records) refuse(`A table has at most ${DATA_LIMITS.records} records.`);
  run.last ??= run.source.last();
  const place = orderOf(order) ?? orderAfter(run.last);
  if (place > run.last) run.last = place;
  const record: TableRecord = { id, order: place, ver: 0, values: merged(run, {}, values), ...(run.batch.by && { by: run.batch.by }) };
  run.drafts.set(id, { start: null, record, isDeleted: false });
}

function holds(record: TableRecord, was: Patch): boolean {
  return Object.entries(was).every(([id, value]) => same(record.values[id], value ?? undefined));
}

function isStale({ start, record }: Draft, { ver, was }: { ver?: number | undefined; was?: Patch | undefined }): boolean {
  if (was) return !holds(record, was);
  return ver !== undefined && start !== null && start.record.ver > ver;
}

function set(run: Run, op: Op<'set'>): void {
  const draft = draftOf(run, op.id);
  if (draft.isDeleted || isStale(draft, op)) {
    run.stale.push(op.id);
    return;
  }
  const values = merged(run, draft.record.values, op.values ?? {});
  run.drafts.set(op.id, { ...draft, record: { ...draft.record, values, order: orderOf(op.order) ?? draft.record.order } });
}

function remove(run: Run, op: Op<'delete'>): void {
  const draft = draftOf(run, op.id);
  // What is gone already is gone.
  if (draft.isDeleted) return;
  if (isStale(draft, op)) {
    run.stale.push(op.id);
    return;
  }
  run.count = (run.count ?? run.source.count()) - 1;
  run.drafts.set(op.id, { ...draft, isDeleted: true });
}

function restore(run: Run, { id }: Op<'restore'>): void {
  const draft = draftOf(run, id);
  if (!draft.isDeleted) return;
  run.count = (run.count ?? run.source.count()) + 1;
  if (run.count > DATA_LIMITS.records) refuse(`A table has at most ${DATA_LIMITS.records} records.`);
  run.drafts.set(id, { ...draft, isDeleted: false });
}

/** The list with the item in the place it had, or after `after` (null: first; left out: where it was, or last). */
function placed<T extends { id: string }>(list: readonly T[], item: T, after: string | null | undefined): T[] {
  const was = list.findIndex((one) => one.id === item.id);
  const rest = list.filter((one) => one.id !== item.id);
  let at = was < 0 ? rest.length : was;
  if (after !== undefined) at = after === null ? 0 : rest.findIndex((one) => one.id === after) + 1 || rest.length;
  return [...rest.slice(0, at), item, ...rest.slice(at)];
}

/** Gives every record that is there what `next` makes of its value of a property: undefined takes it away. */
function rewrite(run: Run, id: string, next: (value: Value) => unknown): void {
  const ids = new Set([...run.source.all().map((record) => record.id), ...run.drafts.keys()]);
  for (const recordId of ids) {
    const draft = draftOf(run, recordId);
    const value = draft.record.values[id];
    if (draft.isDeleted || value === undefined) continue;
    const made = next(value);
    const values = made === undefined ? without(draft.record.values, id) : { ...draft.record.values, [id]: made as Value };
    run.drafts.set(recordId, { ...draft, record: { ...draft.record, values } });
  }
}

const convert = (run: Run, from: Property, to: Property): void => rewrite(run, from.id, (value) => convertValue(from, to, value));

/** The options that are gone leave the records that had them. */
function prune(run: Run, { id, options = [] }: Property): void {
  const left = new Set(options.map((option) => option.id));
  rewrite(run, id, (value): unknown => {
    if (Array.isArray(value)) return (value as string[]).filter((one) => left.has(one));
    return typeof value === 'string' && left.has(value) ? value : undefined;
  });
}

const lostOptions = (from: Property, to: Property): boolean => (from.options ?? []).some((option) => !(to.options ?? []).some((other) => other.id === option.id));

function putProperty(run: Run, { property, after, keep }: Op<'put_property'>): void {
  const wrong = checkProperty(property);
  if (wrong) refuse(wrong);
  const old = run.def.properties.find((one) => one.id === property.id);
  if (old && (old.type === 'title') !== (property.type === 'title')) refuse('The title property keeps its type.');
  run.def = { ...run.def, properties: placed(run.def.properties, property, after) };
  if (!old || keep) return;
  if (old.type !== property.type) convert(run, old, property);
  else if (lostOptions(old, property)) prune(run, property);
}

function deleteProperty(run: Run, { id }: Op<'delete_property'>): void {
  const property = run.def.properties.find((one) => one.id === id) ?? refuse(`There is no property ${id} in this table.`);
  if (property.type === 'title') refuse('The title property cannot be deleted.');
  run.def = { ...run.def, properties: run.def.properties.filter((one) => one.id !== id) };
}

type Handler = { handle(run: Run, op: TableOp): void }['handle'];
const HANDLERS: Readonly<Record<string, Handler>> = {
  rename: (run, op: Op<'rename'>) => {
    run.def = { ...run.def, name: op.name.replace(/\s+/g, ' ').trim() };
  },
  put_property: putProperty,
  delete_property: deleteProperty,
  put_view: (run, { view, after }: Op<'put_view'>) => {
    run.def = { ...run.def, views: placed(run.def.views, view, after) };
  },
  delete_view: (run, { id }: Op<'delete_view'>) => {
    run.def = { ...run.def, views: run.def.views.filter((view) => view.id !== id) };
  },
  add,
  set,
  delete: remove,
  restore,
} satisfies { [K in TableOp['op']]: (run: Run, op: Op<K>) => void };

const isNews = ({ start, record, isDeleted }: Draft): boolean => start === null || start.isDeleted !== isDeleted || !same(start.record, record);

function changesOf(run: Run): TableChanges {
  const records = [...run.drafts].filter(([, draft]) => isNews(draft)).map(([id, { start, record, isDeleted }]) => ({ id, before: start, after: { record: { ...record, ver: (start?.record.ver ?? 0) + 1 }, isDeleted } }));
  const before = run.source.def;
  return { records, ...(!same(before, run.def) && { def: { before, after: run.def } }) };
}

function run(made: Run): TableResult {
  for (const op of made.batch.ops) HANDLERS[op.op]?.(made, op);
  const wrong = made.def === made.source.def ? null : checkDef(made.def);
  if (wrong) return { ok: false, error: wrong };
  const stale = [...new Set(made.stale)];
  if (stale.length > 0 && made.batch.stale === 'refuse') return { ok: false, error: `Changed by someone else meanwhile: ${stale.join(', ')}. Read them again.`, stale };
  return { ok: true, changes: changesOf(made), stale };
}

/** Makes the changes of a batch on a table. */
function applyTable(source: TableSource, batch: TableBatch): TableResult {
  try {
    return run({ source, batch, def: source.def, drafts: new Map(), stale: [], last: null, count: null });
  } catch (error) {
    if (error instanceof Refused) return { ok: false, error: error.message };
    throw error;
  }
}

export type { TableBatch, TableResult, TableSource };
export { applyTable };
