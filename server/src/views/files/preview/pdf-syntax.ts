// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The values of a PDF, read from its bytes as latin1 (one character a byte): numbers, strings, names, lists,
// dictionaries, references and the words that are operators.

interface PdfName {
  readonly name: string;
}

/** A string's bytes, one character each. */
interface PdfString {
  readonly bytes: string;
}

interface PdfRef {
  readonly ref: number;
}

interface PdfWord {
  readonly word: string;
}

export type PdfDict = ReadonlyMap<string, PdfValue>;
export type PdfValue = number | PdfName | PdfString | PdfRef | PdfWord | PdfDict | readonly PdfValue[];

interface Read {
  readonly value: PdfValue;
  /** Where the next value starts. */
  readonly end: number;
}

export const isList = (value: PdfValue | undefined): value is readonly PdfValue[] => Array.isArray(value);
export const isDict = (value: PdfValue | undefined): value is PdfDict => value instanceof Map;
export const nameOf = (value: PdfValue | undefined): string => (typeof value === 'object' && 'name' in value ? value.name : '');
export const wordOf = (value: PdfValue | undefined): string => (typeof value === 'object' && 'word' in value ? value.word : '');
export const bytesOf = (value: PdfValue | undefined): string => (typeof value === 'object' && 'bytes' in value ? value.bytes : '');
export const numberOf = (value: PdfValue | undefined): number => (typeof value === 'number' ? value : 0);

const BLANK = new Set(['\0', '\t', '\n', '\f', '\r', ' ']);
const DELIMITER = new Set(['(', ')', '<', '>', '[', ']', '{', '}', '/', '%']);
/** Lists and dictionaries inside one another past this are not read. */
const MOST_DEEP = 64;

/** Past blanks and comments. */
export function skip(source: string, from: number): number {
  let at = from;
  for (;;) {
    while (BLANK.has(source.charAt(at))) at += 1;
    if (source.charAt(at) !== '%') return at;
    while (at < source.length && source.charAt(at) !== '\n' && source.charAt(at) !== '\r') at += 1;
  }
}

const ESCAPES: ReadonlyMap<string, string> = new Map(Object.entries({ n: '\n', r: '\r', t: '\t', b: '\b', f: '\f', '\n': '', '\r': '' }));

/** The character an escape of a string stands for, and how long it was written. */
function escapeAt(source: string, at: number): [string, number] {
  const octal = /^[0-7]{1,3}/.exec(source.slice(at, at + 3))?.[0];
  if (octal !== undefined) return [String.fromCharCode(Number.parseInt(octal, 8) % 256), octal.length];
  const char = source.charAt(at);
  return [ESCAPES.get(char) ?? char, 1];
}

/** '(…)', brackets inside it paired. */
function literal(source: string, from: number): Read {
  let bytes = '';
  let depth = 1;
  let at = from + 1;
  for (; at < source.length; at += 1) {
    const char = source.charAt(at);
    if (char === '\\') {
      const [written, length] = escapeAt(source, at + 1);
      bytes += written;
      at += length;
      continue;
    }
    depth += Number(char === '(') - Number(char === ')');
    if (depth === 0) break;
    bytes += char;
  }
  return { value: { bytes }, end: at + 1 };
}

/** '<…>' in hexadecimal; an odd digit at the end is a high one. */
function hex(source: string, from: number): Read {
  const close = source.indexOf('>', from);
  const end = close < 0 ? source.length : close;
  const digits = source.slice(from + 1, end).replace(/[^0-9a-fA-F]/g, '');
  let bytes = '';
  for (let at = 0; at < digits.length; at += 2) bytes += String.fromCharCode(Number.parseInt(digits.slice(at, at + 2).padEnd(2, '0'), 16));
  return { value: { bytes }, end: end + 1 };
}

/** Where a word that starts at `from` is over. */
function wordEnd(source: string, from: number): number {
  let at = from;
  while (at < source.length && !BLANK.has(source.charAt(at)) && !DELIMITER.has(source.charAt(at))) at += 1;
  return at;
}

const DIGITS = /^\d*$/;

/** Digits with at most one dot among them, and a sign before. */
function isNumber(word: string): boolean {
  const parts = (word.startsWith('+') || word.startsWith('-') ? word.slice(1) : word).split('.');
  return parts.length <= 2 && parts.every((part) => DIGITS.test(part)) && parts.join('') !== '';
}

/** A list up to `close`; '12 0 R' in it is one reference. */
function items(source: string, from: number, { close, deep }: { close: string; deep: number }): { found: PdfValue[]; end: number } {
  const found: PdfValue[] = [];
  let at = skip(source, from);
  while (at < source.length && !source.startsWith(close, at)) {
    const { value, end } = readValue(source, at, deep + 1);
    if (wordOf(value) === 'R') found.splice(-2, 2, { ref: numberOf(found.at(-2)) });
    else found.push(value);
    at = skip(source, end);
  }
  return { found, end: at + close.length };
}

function dictionary(source: string, from: number, deep: number): Read {
  const { found, end } = items(source, from + 2, { close: '>>', deep });
  const entries = new Map<string, PdfValue>();
  let key: PdfValue | undefined;
  for (const value of found) {
    if (key === undefined) key = value;
    else {
      entries.set(nameOf(key), value);
      key = undefined;
    }
  }
  return { value: entries, end };
}

/** The value that starts at `from`, blanks before it skipped. */
export function readValue(source: string, from: number, deep = 0): Read {
  const at = skip(source, from);
  const char = source.charAt(at);
  if (deep > MOST_DEEP) return { value: { word: '' }, end: source.length };
  if (char === '(') return literal(source, at);
  if (source.startsWith('<<', at)) return dictionary(source, at, deep);
  if (char === '<') return hex(source, at);
  if (char === '[') {
    const { found, end } = items(source, at + 1, { close: ']', deep });
    return { value: found, end };
  }
  if (char === '/') {
    const end = wordEnd(source, at + 1);
    return { value: { name: source.slice(at + 1, end).replace(/#([0-9a-fA-F]{2})/g, (_, code: string) => String.fromCharCode(Number.parseInt(code, 16))) }, end };
  }
  // A delimiter that opens nothing is a word of its own.
  const end = Math.max(wordEnd(source, at), at + 1);
  const word = source.slice(at, end);
  return { value: isNumber(word) ? Number(word) : { word }, end };
}
