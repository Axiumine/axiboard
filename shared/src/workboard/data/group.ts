// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// group.ts — the records of a view in groups by a property: the columns of a board, the headings of a list or a table.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Property, TableRecord, Value } from './model';
import { natural } from './query';
import type { Group } from './query';
import { shownText } from './text';
import { isEmpty } from './values';

const NONE = '';
const CHOICES = new Set(['select', 'status', 'multi_select']);

/** The groups that are there whether or not something is in them, in their order. */
function fixed(property: Property): Group[] {
  if (property.type === 'checkbox') {
    return [
      { key: 'false', name: `Not ${property.name.toLowerCase()}`, value: false, records: [] },
      { key: 'true', name: property.name, value: true, records: [] },
    ];
  }
  if (!CHOICES.has(property.type)) return [];
  const many = property.type === 'multi_select';
  return (property.options ?? []).map(({ id, name, color }) => ({ key: id, name, color, value: many ? [id] : id, records: [] }));
}

function keysOf(property: Property, value: Value | undefined): string[] {
  if (property.type === 'checkbox') return [String(value === true)];
  if (value === undefined || isEmpty(value)) return [NONE];
  if (Array.isArray(value)) return value as string[];
  if (typeof value === 'object') return ['start' in value ? value.start.slice(0, 10) : NONE];
  return [CHOICES.has(property.type) ? String(value) : shownText(property, value)];
}

/** What a record dropped in a group is given, when there is no option for it: a day, a number, a text. */
const VALUES: Readonly<Record<string, (key: string) => Value>> = { date: (key) => ({ start: key }), number: Number };
const made = (property: Property, key: string): Group => ({ key, name: key, value: (VALUES[property.type] ?? String)(key), records: [] });

function groupRecords(property: Property, records: readonly TableRecord[]): Group[] {
  const groups = new Map(fixed(property).map((group) => [group.key, group]));
  const none: Group = { key: NONE, name: `No ${property.name.toLowerCase()}`, value: null, records: [] };
  const known = groups.size;
  for (const record of records) {
    for (const key of keysOf(property, record.values[property.id])) {
      let group = key === NONE ? none : groups.get(key);
      if (!group) {
        group = made(property, key);
        groups.set(key, group);
      }
      group.records.push(record);
    }
  }
  const all = [...groups.values()];
  if (known === 0) all.sort((a, b) => natural(a.key, b.key));
  return none.records.length > 0 || CHOICES.has(property.type) ? [...all, none] : all;
}

export { groupRecords };
