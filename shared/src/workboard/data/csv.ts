// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// csv.ts — comma separated text, read and written. The separator is guessed among comma, semicolon and tab.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const SEPARATORS = [',', ';', '\t'] as const;

/** The one that the first line has most of, outside quotes. */
function separatorOf(text: string): string {
  const first = text.slice(0, text.indexOf('\n') + 1 || text.length).replace(/"[^"]*"/g, '');
  const count = (separator: string): number => first.split(separator).length - 1;
  return [...SEPARATORS].sort((a, b) => count(b) - count(a))[0] ?? ',';
}

interface Reading {
  rows: string[][];
  row: string[];
  cell: string;
  isQuoted: boolean;
}

const endCell = (reading: Reading): void => {
  reading.row.push(reading.cell);
  reading.cell = '';
};
const endRow = (reading: Reading): void => {
  endCell(reading);
  if (reading.row.length > 1 || reading.row[0] !== '') reading.rows.push(reading.row);
  reading.row = [];
};

/** Reads the character at `at` inside quotes; returns how many were used. */
function quoted(reading: Reading, text: string, at: number): number {
  const char = text.charAt(at);
  if (char !== '"') reading.cell += char;
  else if (text.charAt(at + 1) === '"') {
    reading.cell += '"';
    return 2;
  } else reading.isQuoted = false;
  return 1;
}

function bare(reading: Reading, char: string, separator: string): void {
  if (char === '"' && reading.cell === '') reading.isQuoted = true;
  else if (char === separator) endCell(reading);
  else if (char === '\n') endRow(reading);
  else if (char !== '\r') reading.cell += char;
}

/** The rows of a CSV text; empty lines are left out. */
function parseCsv(given: string): { rows: string[][]; separator: string } {
  const text = given.startsWith('\uFEFF') ? given.slice(1) : given;
  const separator = separatorOf(text);
  const reading: Reading = { rows: [], row: [], cell: '', isQuoted: false };
  for (let at = 0; at < text.length;) {
    if (reading.isQuoted) at += quoted(reading, text, at);
    else bare(reading, text.charAt(at++), separator);
  }
  if (reading.cell !== '' || reading.row.length > 0) endRow(reading);
  return { rows: reading.rows, separator };
}

// A spreadsheet runs a cell that begins like a formula: a quote before it keeps it a text. A number is left as it is.
const FORMULA = /^[=+\-@\t\r]/;
const isNumber = (value: string): boolean => value.trim() === value && Number.isFinite(Number(value));

function cellOf(value: string): string {
  const safe = FORMULA.test(value) && !isNumber(value) ? `'${value}` : value;
  return /[",\n\r]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe;
}

/** What parseCsv reads back, but for the quote before what looks like a formula. */
const writeCsv = (rows: readonly (readonly string[])[]): string => rows.map((row) => `${row.map(cellOf).join(',')}\r\n`).join('');

export { parseCsv, writeCsv };
