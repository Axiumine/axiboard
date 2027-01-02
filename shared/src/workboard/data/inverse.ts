// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// inverse.ts — the changes that take a batch back. A record goes back only where nobody changed the same again.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { same } from '../same';
import type { TableDef } from './model';
import type { Patch, RecordChange, TableChanges, TableOp } from './ops';

const previous = (list: readonly { id: string }[], id: string): string | null => {
  const at = list.findIndex((one) => one.id === id);
  return at > 0 ? (list[at - 1]?.id ?? null) : null;
};

function propertiesBack(before: TableDef, after: TableDef): TableOp[] {
  const now = new Map(after.properties.map((property) => [property.id, property]));
  const had = new Set(before.properties.map((property) => property.id));
  const added = after.properties.filter((property) => !had.has(property.id)).map(({ id }): TableOp => ({ op: 'delete_property', id }));
  const moved = !same(
    before.properties.map(({ id }) => id),
    after.properties.map(({ id }) => id),
  );
  const back = before.properties.filter((property) => moved || !same(property, now.get(property.id))).map((property): TableOp => ({ op: 'put_property', property, after: previous(before.properties, property.id), keep: true }));
  return [...added, ...back];
}

function viewsBack(before: TableDef, after: TableDef): TableOp[] {
  const now = new Map(after.views.map((view) => [view.id, view]));
  const had = new Set(before.views.map((view) => view.id));
  const added = after.views.filter((view) => !had.has(view.id)).map(({ id }): TableOp => ({ op: 'delete_view', id }));
  const back = before.views.filter((view) => !same(view, now.get(view.id))).map((view): TableOp => ({ op: 'put_view', view, after: previous(before.views, view.id) }));
  return [...added, ...back];
}

/** The values in which two records differ: what to set on `from` to have those of `to`. */
function valuesBetween(from: object, to: object): Patch {
  const names = [...new Set([...Object.keys(from), ...Object.keys(to)])].filter((name) => !same(Reflect.get(from, name), Reflect.get(to, name)));
  return Object.fromEntries(names.map((name) => [name, (Reflect.get(to, name) as unknown) ?? null]));
}

function recordBack({ id, before, after }: RecordChange): TableOp {
  if (after.isDeleted) return { op: 'restore', id };
  if (!before || before.isDeleted) return { op: 'delete', id, ver: after.record.ver };
  const values = valuesBetween(after.record.values, before.record.values);
  const was = valuesBetween(before.record.values, after.record.values);
  return { op: 'set', id, values, was, ...(before.record.order !== after.record.order && { order: before.record.order }) };
}

/** The table first: a value goes back into the type it was of. */
function inverseOfTable({ def, records }: TableChanges): TableOp[] {
  const name: TableOp[] = def && def.before.name !== def.after.name ? [{ op: 'rename', name: def.before.name }] : [];
  const table = def ? [...name, ...propertiesBack(def.before, def.after), ...viewsBack(def.before, def.after)] : [];
  return [...table, ...[...records].reverse().map(recordBack)];
}

export { inverseOfTable, valuesBetween };
