// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// values.ts — what a property of each type holds, and whether a value is one: the refusal is in words that whoever wrote
// it can act on.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isRecord } from '../fields';
import { isMoment } from './dates';
import { DATA_LIMITS } from './model';
import type { DateValue, Option, Property, PropertyType, Value } from './model';

type Check = (value: unknown, property: Property) => string | null;

const named = (property: Property): string => `"${property.name}"`;
const optionNames = (property: Property): string => (property.options ?? []).map(({ name }) => name).join(', ') || 'none yet';
const hasOption = (property: Property, id: unknown): boolean => (property.options ?? []).some((option) => option.id === id);

const textCheck: Check = (value, property) => (typeof value === 'string' && value.length <= DATA_LIMITS.text ? null : `${named(property)} must be a text of at most ${DATA_LIMITS.text} characters`);
const optionCheck: Check = (value, property) => (hasOption(property, value) ? null : `${named(property)} must be one of its options: ${optionNames(property)}`);
const manyCheck: Check = (value, property) => (Array.isArray(value) && value.every((id) => hasOption(property, id)) ? null : `${named(property)} must be a list of its options: ${optionNames(property)}`);

const isDateValue = (value: unknown): value is DateValue => {
  if (!isRecord(value)) return false;
  const { start, end } = value;
  if (!isMoment(start)) return false;
  return end === undefined || (isMoment(end) && end >= start);
};

const CHECKS: Readonly<Record<PropertyType, Check>> = {
  title: textCheck,
  text: textCheck,
  url: textCheck,
  file: textCheck,
  number: (value, property) => (typeof value === 'number' && Number.isFinite(value) ? null : `${named(property)} must be a number`),
  checkbox: (value, property) => (typeof value === 'boolean' ? null : `${named(property)} must be true or false`),
  date: (value, property) => (isDateValue(value) ? null : `${named(property)} must be {"start":"2027-01-14"} or with a time "2027-01-14T09:30", and an "end" not before it`),
  select: optionCheck,
  status: optionCheck,
  multi_select: manyCheck,
};

const isKnownType = (type: string): type is PropertyType => Object.hasOwn(CHECKS, type);

/** What is wrong with a value for this property; null when nothing is. A property of a type not known here takes none. */
function checkValue(property: Property, value: unknown): string | null {
  if (!isKnownType(property.type)) return `${named(property)} is of a newer version of Axiboard: it cannot be changed here`;
  if (property.readOnly) return `${named(property)} cannot be changed`;
  return CHECKS[property.type](value, property);
}

/** Whether there is nothing there: a box that is not ticked is not empty, it is unticked. */
const isEmpty = (value: Value | undefined): boolean => value === undefined || value === '' || (Array.isArray(value) && value.length === 0);

const optionOf = (property: Property, id: unknown): Option | undefined => (property.options ?? []).find((option) => option.id === id);

export { checkValue, isDateValue, isEmpty, isKnownType, optionOf };
