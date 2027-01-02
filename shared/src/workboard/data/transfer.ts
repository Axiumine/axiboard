// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// transfer.ts — a table out as CSV or as a file of its own, and rows of a CSV in: the types of the columns are guessed, and
// what does not fit is said before anything is made.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { isRecord } from '../fields';
import { writeCsv } from './csv';
import { momentOf } from './dates';
import type { Property, PropertyType, TableDef, TableRecord, Value } from './model';
import { byOrder } from './query';
import { columnsOf } from './schema';
import { fromText, numberOf, toText } from './text';

const FORMAT = 'axiboard-table';

/** Every property of the table, the title first, and a line for each record in its order. */
function tableToCsv({ properties }: TableDef, records: readonly TableRecord[]): string {
  const columns = columnsOf(properties, undefined);
  const rows = [...records].sort(byOrder).map((record) => columns.map((property) => toText(property, record.values[property.id])));
  return writeCsv([columns.map(({ name }) => name), ...rows]);
}

/** A table as a file that can be brought in again. */
function writeTableFile({ name, properties, views }: TableDef, records: readonly TableRecord[]): string {
  const rows = [...records].sort(byOrder).map(({ id, order, values }) => ({ id, order, values }));
  return `${JSON.stringify({ format: FORMAT, version: 1, name, properties, views, records: rows }, null, 2)}\n`;
}

interface TableFile {
  def: TableDef;
  records: { id: string; order?: string; values: Record<string, unknown> }[];
}

const isRow = (row: unknown): boolean => isRecord(row) && typeof row['id'] === 'string' && isRecord(row['values']);
const listOf = (value: unknown, is: (item: unknown) => boolean): value is unknown[] => Array.isArray(value) && value.every(is);

function tableOf({ name, properties, views, records }: Record<string, unknown>): TableFile | null {
  if (typeof name !== 'string' || !listOf(properties, isRecord) || !listOf(views, isRecord) || !listOf(records, isRow)) return null;
  return { def: { name, properties: properties as unknown as Property[], views: views as unknown as TableDef['views'] }, records: records as TableFile['records'] };
}

/** The table of such a file; what it holds is looked at as it is brought in. */
function readTableFile(text: string): TableFile | { error: string } {
  let read: unknown;
  try {
    read = JSON.parse(text);
  } catch {
    return { error: 'This file is not JSON.' };
  }
  if (!isRecord(read) || read['format'] !== FORMAT) return { error: 'This is not a table that Axiboard wrote.' };
  return tableOf(read) ?? { error: 'This table file is incomplete.' };
}

const isYesNo = (text: string): boolean => /^(?:true|false|yes|no|\[x\]|\[ \])$/i.test(text);

const GUESSES: readonly (readonly [PropertyType, (text: string) => boolean])[] = [
  ['checkbox', isYesNo],
  ['date', (text) => momentOf(text) !== null],
  ['number', (text) => /^[^a-z]*$/i.test(text) && numberOf(text) !== null],
  ['url', (text) => /^https?:\/\/\S+$/i.test(text)],
];

/** The type that every value of a column fits: a few values that come back make a choice. */
function guessType(values: readonly string[]): PropertyType {
  const filled = values.map((value) => value.trim()).filter(Boolean);
  if (filled.length === 0) return 'text';
  const fit = GUESSES.find(([, is]) => filled.every(is));
  if (fit) return fit[0];
  const different = new Set(filled.map((value) => value.toLowerCase()));
  const isChoice = different.size <= 12 && different.size * 2 <= filled.length && filled.every((value) => value.length <= 40);
  return isChoice ? 'select' : 'text';
}

interface Problem {
  row: number;
  column: number;
  text: string;
  why: string;
}
interface Imported {
  rows: Record<string, Value>[];
  problems: Problem[];
}

/** The rows as values of the properties each column goes to (null: left out); what does not fit is left empty and named. */
function importRows(columns: readonly (Property | null)[], rows: readonly (readonly string[])[]): Imported {
  const problems: Problem[] = [];
  const made = rows.map((cells, row) => {
    const values: Record<string, Value> = {};
    for (const [column, property] of columns.entries()) {
      const text = cells[column] ?? '';
      if (!property || text === '') continue;
      const read = fromText(property, text);
      if ('error' in read) problems.push({ row, column, text, why: read.error });
      else if (read.value !== null) values[property.id] = read.value;
    }
    return values;
  });
  return { rows: made, problems };
}

export type { Imported, Problem, TableFile };
export { guessType, importRows, readTableFile, tableToCsv, writeTableFile };
