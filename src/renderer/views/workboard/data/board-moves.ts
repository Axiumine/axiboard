// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a card goes on a board: into which column, before which card, and the change that says so.
import type { Property, TableRecord, Value } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import type { Group } from '../../../../../shared/src/workboard/data/query';
import { between } from '../../../../../shared/src/workboard/order';
import { same } from '../../../../../shared/src/workboard/same';

export interface Drop {
  column: string;
  /** The card it goes before; null for the end of the column. */
  before: string | null;
}

interface Move {
  groups: readonly Group[];
  property: Property;
  /** Whether the order of the cards is the records' own, and so can be changed. */
  isOrdered: boolean;
}

/** Whether the order is between two, each '' for none. */
const fits = (order: string, above: string, below: string): boolean => order > above && (below === '' || order < below);

/** The place between the card before which it goes and the one above that. */
function orderIn(records: readonly TableRecord[], { id, order }: TableRecord, before: string | null): string | undefined {
  const rest = records.filter((record) => record.id !== id);
  const at = before === null ? rest.length : rest.findIndex((record) => record.id === before);
  if (at < 0) return undefined;
  const [above = '', below = ''] = [rest[at - 1]?.order, rest[at]?.order];
  // One that is there already stays: the table, which shows the same order, does not move for nothing.
  if (fits(order, above, below)) return undefined;
  return below === '' || above < below ? between(above, below) : undefined;
}

const isThere = (group: Group, id: string, before: string | null): boolean => {
  const at = group.records.findIndex((record) => record.id === id);
  return at >= 0 && (before === id || (group.records[at + 1]?.id ?? null) === before);
};

export function moveOps({ groups, property, isOrdered }: Move, record: TableRecord, { column, before }: Drop): TableOp[] {
  const group = groups.find((one) => one.key === column);
  if (!group || isThere(group, record.id, before)) return [];
  const had = record.values[property.id] ?? null;
  const value: Value | null = group.value;
  const order = isOrdered ? orderIn(group.records, record, before) : undefined;
  const isSame = same(had, value);
  if (isSame && order === undefined) return [];
  return [{ op: 'set', id: record.id, ...(!isSame && { values: { [property.id]: value } }), ...(order !== undefined && { order }), ver: record.ver }];
}

const SIDE: Readonly<Record<string, number>> = { ArrowLeft: -1, ArrowRight: 1 };

/** Above the card over it, or below the one under it. */
function withinColumn({ key: column, records }: Group, id: string, key: string): Drop | null {
  const place = records.findIndex((record) => record.id === id);
  if (key === 'ArrowUp') return place > 0 ? { column, before: records[place - 1]?.id ?? null } : null;
  return key === 'ArrowDown' && place < records.length - 1 ? { column, before: records[place + 2]?.id ?? null } : null;
}

/** A step with the keyboard: to the column beside, or above or below in its own. */
export function stepDrop(groups: readonly Group[], column: string, id: string, key: string): Drop | null {
  const at = groups.findIndex((group) => group.key === column);
  const group = groups[at];
  if (!group) return null;
  const across = SIDE[key];
  if (across === undefined) return withinColumn(group, id, key);
  const next = groups[at + across];
  return next ? { column: next.key, before: null } : null;
}
