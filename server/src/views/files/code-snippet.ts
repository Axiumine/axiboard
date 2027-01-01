// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A completion written as a snippet (LSP's syntax): the text it puts, and what of it is selected, which is the first
// field to fill in, else where it says the cursor ends ($0), else its end.

interface Expanded {
  readonly text: string;
  readonly from: number;
  readonly to: number;
}

interface Stop {
  readonly field: number;
  readonly from: number;
  readonly to: number;
}

interface Reading {
  readonly source: string;
  at: number;
  text: string;
  readonly stops: Stop[];
}

const DIGIT = /\d/;
const NAME = /[A-Za-z_]/;
const ESCAPED: ReadonlySet<string> = new Set(['$', '}', '\\', ',', '|']);

const here = (reading: Reading): string => reading.source.charAt(reading.at);

/** The run of characters that match, read. */
function run(reading: Reading, like: RegExp): string {
  let read = '';
  while (like.test(here(reading))) {
    read += here(reading);
    reading.at += 1;
  }
  return read;
}

/** What stands inside a field, up to its closing brace. */
function inside(reading: Reading): void {
  while (reading.at < reading.source.length && here(reading) !== '}') one(reading);
  reading.at += 1;
}

/** `|a,b|}`: the first choice is put. */
function choices(reading: Reading): void {
  const end = reading.source.indexOf('|}', reading.at + 1);
  const until = end < 0 ? reading.source.length : end;
  reading.text += String(reading.source.slice(reading.at + 1, until).split(',')[0]);
  reading.at = until + 2;
}

/** After `${` and a field's number: `}`, `:default}` or `|choices|}`. */
function field(reading: Reading, number: number): void {
  const from = reading.text.length;
  if (here(reading) === '|') choices(reading);
  else {
    if (here(reading) === ':') reading.at += 1;
    inside(reading);
  }
  reading.stops.push({ field: number, from, to: reading.text.length });
}

/** After `${`: a variable, which puts its default alone. */
function variable(reading: Reading): void {
  run(reading, /\w/);
  if (here(reading) === ':') reading.at += 1;
  inside(reading);
}

/** After `${`: a field, or a variable. */
function braced(reading: Reading): void {
  reading.at += 1;
  const number = run(reading, DIGIT);
  if (number) field(reading, Number(number));
  else variable(reading);
}

/** After `$`: a field to fill in, a variable the editor knows nothing of (which puts nothing), or the sign itself. */
function plain(reading: Reading): void {
  const number = run(reading, DIGIT);
  const from = reading.text.length;
  if (number) reading.stops.push({ field: Number(number), from, to: from });
  else if (NAME.test(here(reading))) run(reading, /\w/);
  else reading.text += '$';
}

function dollar(reading: Reading): void {
  reading.at += 1;
  if (here(reading) === '{') braced(reading);
  else plain(reading);
}

function character(reading: Reading): void {
  const next = reading.source.charAt(reading.at + 1);
  const escaped = here(reading) === '\\' && ESCAPED.has(next);
  reading.text += escaped ? next : here(reading);
  reading.at += escaped ? 2 : 1;
}

function one(reading: Reading): void {
  if (here(reading) === '$') dollar(reading);
  else character(reading);
}

/** The field with the lowest number, `0` last of all. */
const order = ({ field: number }: Stop): number => (number === 0 ? Number.MAX_SAFE_INTEGER : number);

export function expandSnippet(source: string): Expanded {
  const reading: Reading = { source, at: 0, text: '', stops: [] };
  while (reading.at < source.length) one(reading);
  const [first] = reading.stops.toSorted((a, b) => order(a) - order(b));
  const end = reading.text.length;
  return { text: reading.text, from: first?.from ?? end, to: first?.to ?? end };
}
