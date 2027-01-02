// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// text.ts — a value as a text and back, for typing in a cell, pasting, CSV and the agents' tools. What is written out reads
// back the same.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isMoment, momentOf } from './dates';
import type { DateValue, NumberFormat, Option, Property, Value } from './model';
import { isEmpty, isKnownType, optionOf } from './values';

/** What is read, null for nothing there; or why it cannot be read. */
type Read = { value: Value | null } | { error: string };

const YES = new Set(['true', 'yes', 'y', '1', 'x', 'done', 'checked', '✓', '✔', '[x]']);
const NO = new Set(['false', 'no', 'n', '0', '', 'unchecked', '[ ]']);

/** 1,234.5 and 1.234,5 and 12,5 and € 30: the last mark with other than three digits after it is the decimal one. */
function numberOf(text: string): number | null {
  const [mantissa = '', exponent, ...rest] = text
    .replace(/[\s€$£%']/g, '')
    .toLowerCase()
    .split('e');
  const isExponent = exponent === undefined || /^[+-]?\d+$/.test(exponent);
  if (!/^[+-]?[\d.,]+$/.test(mantissa) || !/\d/.test(mantissa) || !isExponent || rest.length > 0) return null;
  const form = decimalForm(mantissa, mantissa.lastIndexOf(','), mantissa.lastIndexOf('.'));
  const value = Number(exponent === undefined ? form : `${form}e${exponent}`);
  return Number.isFinite(value) ? value : null;
}

function decimalForm(bare: string, comma: number, dot: number): string {
  if (comma >= 0 && dot >= 0) return comma > dot ? bare.replaceAll('.', '').replace(',', '.') : bare.replaceAll(',', '');
  if (comma < 0) return bare.indexOf('.') === dot ? bare : bare.replaceAll('.', '');
  const isThousands = bare.indexOf(',') !== comma || /,\d{3}$/.test(bare);
  return isThousands ? bare.replaceAll(',', '') : bare.replace(',', '.');
}

function dateOf(text: string, property: Property): Read {
  const [first, second, ...rest] = text.split(/→|->|\.\.| - /).map((part) => part.trim());
  const start = momentOf(first ?? '');
  const end = second === undefined ? undefined : momentOf(second);
  if (start === null || end === null || rest.length > 0 || (end !== undefined && end < start)) return { error: `"${text}" is not a date: write 2027-01-14, or 14/01/2027 09:30, or two with → between them (${property.name})` };
  return { value: end === undefined ? { start } : { start, end } };
}

const isNamed = (name: string) => (option: Option) => option.id === name || option.name.trim().toLowerCase() === name.toLowerCase();

function choiceOf(name: string, property: Property): { id: string } | { error: string } {
  const found = (property.options ?? []).find(isNamed(name));
  const names = (property.options ?? []).map((option) => option.name).join(', ');
  return found ? { id: found.id } : { error: `"${name}" is not an option of ${property.name}: ${names || 'it has none yet'}` };
}

function selectOf(text: string, property: Property): Read {
  const found = choiceOf(text, property);
  return 'error' in found ? found : { value: found.id };
}

function multiOf(text: string, property: Property): Read {
  const ids: string[] = [];
  for (const name of text
    .split(/[;,]/)
    .map((part) => part.trim())
    .filter(Boolean)) {
    const found = choiceOf(name, property);
    if ('error' in found) return found;
    ids.push(found.id);
  }
  return { value: [...new Set(ids)] };
}

function checkboxOf(text: string): Read {
  const word = text.toLowerCase();
  if (YES.has(word)) return { value: true };
  return NO.has(word) ? { value: false } : { error: `"${text}" is not yes or no` };
}

const plainText = (text: string): Read => ({ value: text });

const READERS: Readonly<Record<string, (text: string, property: Property) => Read>> = {
  title: plainText,
  text: plainText,
  url: plainText,
  file: plainText,
  number: (text) => {
    const value = numberOf(text);
    return value === null ? { error: `"${text}" is not a number` } : { value };
  },
  checkbox: checkboxOf,
  date: dateOf,
  select: selectOf,
  status: selectOf,
  multi_select: multiOf,
};

/** What somebody typed, as the value of a property; an empty text takes the value away. */
function fromText(property: Property, text: string): Read {
  const trimmed = text.trim();
  const read = isKnownType(property.type) ? READERS[property.type] : undefined;
  if (!read) return { error: `${property.name} cannot be written here` };
  if (trimmed === '') return { value: null };
  return read(property.type === 'title' || property.type === 'text' ? text : trimmed, property);
}

const dateText = ({ start, end }: DateValue): string => {
  const plain = (moment: string): string => (isMoment(moment) ? moment.replace('T', ' ') : moment);
  return end === undefined ? plain(start) : `${plain(start)} → ${plain(end)}`;
};

/** A value as a text that fromText reads back. */
function toText(property: Property, value: Value | undefined): string {
  if (value === undefined) return '';
  const name = (id: string): string => optionOf(property, id)?.name ?? id;
  if (Array.isArray(value)) return value.map(name).join(', ');
  if (typeof value === 'object') return dateText(value as DateValue);
  if (property.type === 'select' || property.type === 'status') return name(String(value));
  if (typeof value === 'boolean') return value ? 'true' : 'false';
  return String(value);
}

function grouped(value: number): string {
  const [whole = '', fraction] = String(Math.abs(value)).split('.');
  let head = whole;
  let tail = '';
  while (head.length > 3) {
    tail = `,${head.slice(-3)}${tail}`;
    head = head.slice(0, -3);
  }
  const after = fraction === undefined ? '' : `.${fraction}`;
  return `${value < 0 ? '-' : ''}${head}${tail}${after}`;
}

const FORMATS: Readonly<Record<NumberFormat, (value: number) => string>> = {
  plain: String,
  grouped,
  percent: (value) => `${value}%`,
  euro: (value) => `€${grouped(value)}`,
  dollar: (value) => `$${grouped(value)}`,
  pound: (value) => `£${grouped(value)}`,
};

/** A number as it is shown. */
const formatNumber = (value: number, format: NumberFormat = 'plain'): string => FORMATS[format](value);

/** What a value reads as on screen, but for a date (dates.ts), which is shown shorter. */
const shownText = (property: Property, value: Value | undefined): string => {
  if (isEmpty(value)) return '';
  return property.type === 'number' && typeof value === 'number' ? formatNumber(value, property.format) : toText(property, value);
};

export type { Read };
export { formatNumber, fromText, numberOf, shownText, toText };
