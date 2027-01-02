// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// ops.ts — the changes to a table: many in one batch, all made or none, as for a board (../ops.ts). The store of the
// computer makes them for good, and a page makes the same ones at once on what it shows.
//
// A change of a record may say what it was made on: `ver`, the version its author saw, or `was`, the values it is to find
// (undoing says so). When that is no longer so the change is stale: the batch is refused, or goes on without it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Property, TableDef, TableRecord, View } from './model';
import { isRecord } from '../fields';

/** The values to change; null takes one away. */
type Patch = Readonly<Record<string, unknown>>;

type TableOp =
  | { op: 'rename'; name: string }
  /** Adds a property, or changes the one with its id; `keep` leaves the values as they are when the type changes. */
  | { op: 'put_property'; property: Property; after?: string | null; keep?: true }
  /** Its values stay in the records, and come back with it. */
  | { op: 'delete_property'; id: string }
  | { op: 'put_view'; view: View; after?: string | null }
  | { op: 'delete_view'; id: string }
  | { op: 'add'; id: string; values: Patch; order?: string }
  | { op: 'set'; id: string; values?: Patch; order?: string; ver?: number | undefined; was?: Patch | undefined }
  | { op: 'delete'; id: string; ver?: number | undefined }
  | { op: 'restore'; id: string };

/** A record as the store has it: one that was deleted can still be had back. */
interface KeptRecord {
  record: TableRecord;
  isDeleted: boolean;
}
interface RecordChange {
  id: string;
  before: KeptRecord | null;
  after: KeptRecord;
}
/** What a batch did: the table before and after when it changed, and each record that did. */
interface TableChanges {
  def?: { before: TableDef; after: TableDef };
  records: RecordChange[];
}

const NEEDS: Readonly<Record<string, (op: Record<string, unknown>) => boolean>> = {
  rename: ({ name }) => typeof name === 'string',
  put_property: ({ property }) => isRecord(property),
  delete_property: ({ id }) => typeof id === 'string',
  put_view: ({ view }) => isRecord(view),
  delete_view: ({ id }) => typeof id === 'string',
  add: ({ id, values }) => typeof id === 'string' && isRecord(values),
  set: ({ id, values, order, ver, was }) => typeof id === 'string' && (values === undefined || isRecord(values)) && (order === undefined || typeof order === 'string') && (ver === undefined || typeof ver === 'number') && (was === undefined || isRecord(was)),
  delete: ({ id, ver }) => typeof id === 'string' && (ver === undefined || typeof ver === 'number'),
  restore: ({ id }) => typeof id === 'string',
};

/** Whether a value has the shape of a change; what it holds is looked at when it is made. */
function isTableOp(value: unknown): value is TableOp {
  if (!isRecord(value) || typeof value['op'] !== 'string' || !Object.hasOwn(NEEDS, value['op'])) return false;
  return NEEDS[value['op']]?.(value) === true;
}

export type { KeptRecord, Patch, RecordChange, TableChanges, TableOp };
export { isTableOp };
