// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// filters.ts — what a filter can ask of a property of each type, and whether a value answers it. The same on every app:
// texts are compared letter by letter after lower-casing, with no rules of a language.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Filter, Property, Rule, Value } from './model';
import { toText } from './text';
import { isEmpty, optionOf } from './values';

type Test = (value: Value | undefined, wanted: unknown, property: Property) => boolean;

const lower = (value: unknown): string => (typeof value === 'string' || typeof value === 'number' ? String(value).toLowerCase() : '');
const textOf = (value: Value | undefined, property: Property): string => toText(property, value).toLowerCase();
const numberIn = (value: Value | undefined): number => (typeof value === 'number' ? value : Number.NaN);
const startOf = (value: Value | undefined): string => (typeof value === 'object' && 'start' in value ? value.start : '');
/** The part of a moment that the rule speaks of: a day takes the whole of it. */
const cut = (value: Value | undefined, wanted: unknown): string => startOf(value).slice(0, lower(wanted).length);
const idsIn = (value: Value | undefined): readonly string[] => {
  if (Array.isArray(value)) return value as string[];
  return typeof value === 'string' ? [value] : [];
};
const wantedIds = (wanted: unknown): string[] => (Array.isArray(wanted) ? wanted.map(String) : [String(wanted)]);
const isOneOf = (value: Value | undefined, wanted: unknown): boolean => idsIn(value).some((id) => wantedIds(wanted).includes(id));

const empty: Readonly<Record<string, Test>> = {
  empty: (value) => isEmpty(value),
  not_empty: (value) => !isEmpty(value),
};
const text: Readonly<Record<string, Test>> = {
  contains: (value, wanted, property) => textOf(value, property).includes(lower(wanted)),
  not_contains: (value, wanted, property) => !textOf(value, property).includes(lower(wanted)),
  is: (value, wanted, property) => textOf(value, property) === lower(wanted),
  is_not: (value, wanted, property) => textOf(value, property) !== lower(wanted),
  starts_with: (value, wanted, property) => textOf(value, property).startsWith(lower(wanted)),
  ...empty,
};
const choice: Readonly<Record<string, Test>> = {
  is: isOneOf,
  is_not: (value, wanted) => !isOneOf(value, wanted),
  ...empty,
};

const OPERATORS: Readonly<Record<string, Readonly<Record<string, Test>>>> = {
  title: text,
  text,
  url: text,
  file: text,
  number: {
    eq: (value, wanted) => numberIn(value) === Number(wanted),
    ne: (value, wanted) => numberIn(value) !== Number(wanted),
    gt: (value, wanted) => numberIn(value) > Number(wanted),
    lt: (value, wanted) => numberIn(value) < Number(wanted),
    gte: (value, wanted) => numberIn(value) >= Number(wanted),
    lte: (value, wanted) => numberIn(value) <= Number(wanted),
    ...empty,
  },
  checkbox: {
    checked: (value) => value === true,
    unchecked: (value) => value !== true,
  },
  date: {
    is: (value, wanted) => !isEmpty(value) && cut(value, wanted) === lower(wanted).toUpperCase(),
    before: (value, wanted) => !isEmpty(value) && cut(value, wanted) < String(wanted),
    after: (value, wanted) => !isEmpty(value) && cut(value, wanted) > String(wanted),
    on_or_before: (value, wanted) => !isEmpty(value) && cut(value, wanted) <= String(wanted),
    on_or_after: (value, wanted) => !isEmpty(value) && cut(value, wanted) >= String(wanted),
    ...empty,
  },
  select: choice,
  status: {
    ...choice,
    /** Which of the three groups of a status its option is in. */
    in_group: (value, wanted, property) => (optionOf(property, value)?.group ?? 'todo') === wanted,
  },
  multi_select: {
    contains: isOneOf,
    not_contains: (value, wanted) => !isOneOf(value, wanted),
    ...empty,
  },
};

/** The operators a property of this type takes. */
const operatorsOf = (type: string): string[] => Object.keys(OPERATORS[type] ?? {});
/** Whether the operator asks for no value. */
const needsNoValue = (op: string): boolean => op === 'empty' || op === 'not_empty' || op === 'checked' || op === 'unchecked';

const isAsked = ({ op, value }: Rule): boolean => needsNoValue(op) || (value !== undefined && value !== '');

type Values = Readonly<Record<string, Value>>;

/** The test of one rule; a rule with no property, no value yet or of a newer version lets everything through. */
function testOf(properties: readonly Property[], rule: Rule): ((values: Values) => boolean) | null {
  const property = properties.find((one) => one.id === rule.property);
  const test = property && OPERATORS[property.type]?.[rule.op];
  if (!property || !test || !isAsked(rule)) return null;
  return (values) => test(values[property.id], rule.value, property);
}

/** Whether a record passes a filter. */
function matcher(properties: readonly Property[], filter: Filter | undefined): (values: Values) => boolean {
  const tests = (filter?.rules ?? []).flatMap((rule) => testOf(properties, rule) ?? []);
  if (tests.length === 0) return () => true;
  return filter?.match === 'any' ? (values) => tests.some((test) => test(values)) : (values) => tests.every((test) => test(values));
}

export { matcher, needsNoValue, operatorsOf };
