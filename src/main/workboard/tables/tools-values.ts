// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What an agent writes, by names, as the ids and values of a table; and a table's records by names, for it to read.
import { momentOf } from '../../../../shared/src/workboard/data/dates';
import type { Option, Property, TableRecord, Value } from '../../../../shared/src/workboard/data/model';
import { STATUS_GROUPS } from '../../../../shared/src/workboard/data/model';
import { fromText, toText } from '../../../../shared/src/workboard/data/text';
import { checkValue } from '../../../../shared/src/workboard/data/values';
import { COLORS } from '../../../../shared/src/workboard/colors';
import { isRecord } from '../../../../shared/src/workboard/fields';
import { fail, record, word } from '../tools-args';

export function propertyNamed(properties: readonly Property[], name: unknown): Property {
  const wanted = word(name, 'A property name').toLowerCase();
  const found = properties.find((property) => property.name.toLowerCase() === wanted || property.id === name);
  return found ?? fail(`There is no property "${String(name)}". There are: ${properties.map((property) => property.name).join(', ')}.`);
}

const read = (property: Property, text: string): Value | null => {
  const made = fromText(property, text);
  return 'error' in made ? fail(made.error) : made.value;
};

function datesOf({ start, end }: Record<string, unknown>): Record<string, string> {
  const from = typeof start === 'string' ? momentOf(start) : null;
  const to = typeof end === 'string' ? momentOf(end) : null;
  if (from === null || (end !== undefined && to === null)) return fail('A date is {"start":"2027-01-14"}, with an optional "end".');
  return { start: from, ...(to !== null && { end: to }) };
}

const manyOf = (property: Property, names: readonly unknown[]): Value => names.flatMap((name) => (read(property, word(name, property.name)) ?? []) as string[]);

/** What is not text: a list of options, the two days of a date, a number or a yes. */
function nativeOf(property: Property, given: unknown): Value {
  if (Array.isArray(given)) return manyOf(property, given);
  const value = property.type === 'date' && isRecord(given) ? datesOf(given) : given;
  const wrong = checkValue(property, value);
  return wrong === null ? (value as Value) : fail(wrong);
}

/** One value as it is kept; null takes it away. */
export function valueOf(property: Property, given: unknown): unknown {
  if (given === null || given === '') return null;
  return typeof given === 'string' ? read(property, given) : nativeOf(property, given);
}

/** {"Status":"Done"} as {status:"done"}. */
export function valuesOf(properties: readonly Property[], given: unknown): Record<string, unknown> {
  const named = Object.entries(record(given, 'The values')).map(([name, value]) => {
    const property = propertyNamed(properties, name);
    return [property.id, valueOf(property, value)] as const;
  });
  return Object.fromEntries(named);
}

export function namedValues(properties: readonly Property[], { id, values }: TableRecord): Record<string, unknown> {
  const filled = properties.flatMap((property) => {
    const value = values[property.id];
    if (value === undefined) return [];
    return [[property.name, property.type === 'number' || property.type === 'checkbox' ? value : toText(property, value)] as const];
  });
  return { id, ...Object.fromEntries(filled) };
}

const STATUS_COLORS = { todo: 'gray', doing: 'blue', done: 'green' } as const;

const groupOf = (name: string, index: number, count: number): (typeof STATUS_GROUPS)[number] => {
  if (/^(done|complete|completed|closed|shipped|finished)$/i.test(name) || index === count - 1) return 'done';
  return index === 0 ? 'todo' : 'doing';
};

/** The options of the names given, those that are there kept as they are. */
export function optionsNamed(type: string, names: unknown, had: readonly Option[], newId: () => string): Option[] {
  const list = (Array.isArray(names) ? names : fail('"options" must be a list of names.')).map((name: unknown) => word(name, 'Each option'));
  return list.map((name, index) => {
    const old = had.find((option) => option.name.toLowerCase() === name.toLowerCase());
    if (old) return old;
    if (type !== 'status') return { id: newId(), name, color: COLORS[index % COLORS.length] ?? 'gray' };
    const group = groupOf(name, index, list.length);
    return { id: newId(), name, color: STATUS_COLORS[group], group };
  });
}
