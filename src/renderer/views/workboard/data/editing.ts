// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The changes that writing in a cell makes: the value, and before it the option that did not exist.
import { COLORS } from '../../../../../shared/src/workboard/colors';
import type { Option, Property, TableRecord, Value } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { same } from '../../../../../shared/src/workboard/same';

export const newId = (): string => globalThis.crypto.randomUUID().slice(0, 12);

export interface Commit {
  value: Value | null;
  /** The property with an option added to it. */
  property?: Property;
}

export function setOps(record: TableRecord, property: Property, { value, property: changed }: Commit): TableOp[] {
  const had = record.values[property.id] ?? null;
  const ops: TableOp[] = changed ? [{ op: 'put_property', property: changed }] : [];
  if (!same(had, value)) ops.push({ op: 'set', id: record.id, values: { [property.id]: value }, ver: record.ver });
  return ops;
}

export function withOption(property: Property, name: string): { property: Property; option: Option } {
  const options = property.options ?? [];
  const option: Option = { id: newId(), name, color: COLORS[options.length % COLORS.length] ?? 'gray', ...(property.type === 'status' && { group: 'todo' as const }) };
  return { property: { ...property, options: [...options, option] }, option };
}

/** What a change did, in words, for the Undo beside it. */
export function said(what: string, record: TableRecord | undefined, title: Property | undefined): string {
  const name = title && record ? record.values[title.id] : undefined;
  return typeof name === 'string' && name !== '' ? `“${name}” ${what}.` : `A record ${what}.`;
}
