// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// convert.ts — what becomes of the values of a property whose type changes, so that what is lost can be said before it is.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { COLORS } from '../colors';
import { DATA_LIMITS } from './model';
import type { Option, Property, PropertyType, Value } from './model';
import { fromText, toText } from './text';
import { isEmpty } from './values';

const CHOICES = new Set(['select', 'multi_select', 'status']);

/** A value of `from` as one of `to`; undefined when it does not fit. */
function convertValue(from: Property, to: Property, value: Value): Value | undefined {
  const read = fromText(to, toText(from, value));
  return 'error' in read || read.value === null ? undefined : read.value;
}

const parts = (from: Property, value: Value, to: string): string[] => {
  const text = toText(from, value);
  return (to === 'multi_select' ? text.split(/[;,]/) : [text]).map((part) => part.trim().slice(0, DATA_LIMITS.name)).filter(Boolean);
};

/** The options for a property that becomes a choice: those it had, and one for each value there is. */
function optionsFor(from: Property, to: PropertyType, values: readonly Value[], newId: () => string): Option[] {
  const options = [...(CHOICES.has(from.type) ? (from.options ?? []) : [])];
  const known = new Set(options.map((option) => option.name.toLowerCase()));
  for (const name of values.flatMap((value) => parts(from, value, to))) {
    if (known.has(name.toLowerCase()) || options.length >= DATA_LIMITS.options) continue;
    known.add(name.toLowerCase());
    options.push({ id: newId(), name, color: COLORS[options.length % COLORS.length] ?? 'gray', ...(to === 'status' && { group: 'todo' as const }) });
  }
  return options;
}

/** The property as it is once it has another type. */
function retyped(property: Property, type: PropertyType, values: readonly Value[], newId: () => string): Property {
  const { id, name } = property;
  return { id, name, type, ...(CHOICES.has(type) && { options: optionsFor(property, type, values, newId) }) };
}

/** How many of the values would not be kept. */
function lostBy(from: Property, to: Property, values: readonly Value[]): number {
  return values.filter((value) => !isEmpty(value) && convertValue(from, to, value) === undefined).length;
}

export { convertValue, lostBy, retyped };
