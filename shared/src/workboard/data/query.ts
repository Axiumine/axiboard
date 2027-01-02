// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// query.ts — which records a view shows and in what order: filter, search, sort and group. Pure, and the same answer on
// every app.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { matcher } from './filters';
import type { Filter, Property, Sort, TableRecord, Value } from './model';
import { shownText } from './text';
import { isEmpty } from './values';

interface Query {
  filter?: Filter | undefined;
  sorts?: readonly Sort[] | undefined;
  search?: string | undefined;
}
interface Group {
  key: string;
  name: string;
  color?: string | undefined;
  /** What a record dropped in it is given; null for the group of those with nothing. */
  value: Value | null;
  records: TableRecord[];
}

const plain = (a: string | number, b: string | number): number => {
  if (a === b) return 0;
  return a < b ? -1 : 1;
};

const CHUNK = /\d+|\D+/g;
const isDigits = (chunk: string): boolean => chunk.charAt(0) >= '0' && chunk.charAt(0) <= '9';
const chunks = (x: string, y: string): number => (isDigits(x) && isDigits(y) ? plain(Number(x), Number(y)) : plain(x, y));

/** "item 2" before "item 10", and no rules of a language. */
function natural(a: string, b: string): number {
  const left = a.match(CHUNK) ?? [];
  const right = b.match(CHUNK) ?? [];
  for (let index = 0; index < left.length && index < right.length; index++) {
    const made = chunks(left[index] ?? '', right[index] ?? '');
    if (made !== 0) return made;
  }
  return plain(left.length, right.length);
}

/** What a value sorts by: its number, then its text; null when there is nothing. */
type Key = readonly [rank: number, text: string] | null;
const optionPlace = (property: Property, id: unknown): number => (property.options ?? []).findIndex((option) => option.id === id);
const momentIn = (value: Value): string => (typeof value === 'object' && 'start' in value ? value.start : '');

const KEYS: Readonly<Record<string, (value: Value, property: Property) => Key>> = {
  number: (value) => [Number(value), ''],
  date: (value) => [0, momentIn(value)],
  select: (value, property) => [optionPlace(property, value), ''],
  status: (value, property) => [optionPlace(property, value), ''],
};

function keyOf(property: Property, value: Value | undefined): Key {
  if (property.type === 'checkbox') return [value === true ? 1 : 0, ''];
  if (value === undefined || isEmpty(value)) return null;
  return KEYS[property.type]?.(value, property) ?? [0, shownText(property, value).toLowerCase()];
}

/** Those with nothing come last, whichever way it is sorted. */
function compareKeys(a: Key, b: Key, sign: number): number {
  if (a === null || b === null) return plain(a === null ? 1 : 0, b === null ? 1 : 0);
  return sign * (plain(a[0], b[0]) || natural(a[1], b[1]));
}

const byOrder = (a: TableRecord, b: TableRecord): number => plain(a.order, b.order) || plain(a.id, b.id);

/** The records in the order of the sorts; those the sorts leave equal are in their own order. */
function sorted(properties: readonly Property[], records: TableRecord[], sorts: readonly Sort[]): TableRecord[] {
  const used = sorts.flatMap(({ property, dir }) => {
    const found = properties.find((one) => one.id === property);
    return found ? [{ property: found, sign: dir === 'desc' ? -1 : 1 }] : [];
  });
  if (used.length === 0) return records.sort(byOrder);
  // The keys are made once: a table has up to twenty thousand records.
  const keyed = records.map((record) => ({ record, keys: used.map(({ property }) => keyOf(property, record.values[property.id])) }));
  keyed.sort((a, b) => {
    for (const [index, { sign }] of used.entries()) {
      const made = compareKeys(a.keys[index] ?? null, b.keys[index] ?? null, sign);
      if (made !== 0) return made;
    }
    return byOrder(a.record, b.record);
  });
  return keyed.map(({ record }) => record);
}

function found(properties: readonly Property[], search: string): (record: TableRecord) => boolean {
  const wanted = search.trim().toLowerCase();
  if (!wanted) return () => true;
  return ({ values }) => properties.some((property) => shownText(property, values[property.id]).toLowerCase().includes(wanted));
}

/** The records of a view, in its order. */
function queryRecords(properties: readonly Property[], records: Iterable<TableRecord>, { filter, sorts = [], search = '' }: Query): TableRecord[] {
  const passes = matcher(properties, filter);
  const has = found(properties, search);
  const kept: TableRecord[] = [];
  for (const record of records) if (passes(record.values) && has(record)) kept.push(record);
  return sorted(properties, kept, sorts);
}

export type { Group, Query };
export { byOrder, natural, queryRecords };
