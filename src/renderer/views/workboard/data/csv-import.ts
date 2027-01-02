// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a CSV file becomes: rows added to a table, each column to a property, or a table of its own with the types guessed.
import { retyped } from '../../../../../shared/src/workboard/data/convert';
import { parseCsv } from '../../../../../shared/src/workboard/data/csv';
import type { Property, TableDef, Value } from '../../../../../shared/src/workboard/data/model';
import { DATA_LIMITS } from '../../../../../shared/src/workboard/data/model';
import { newViews } from '../../../../../shared/src/workboard/data/new-table';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { guessType, importRows, type Imported } from '../../../../../shared/src/workboard/data/transfer';
import { newId } from './editing';

export interface CsvFile {
  name: string;
  header: string[];
  rows: string[][];
  separator: string;
}

export function readCsv(name: string, text: string): CsvFile | null {
  const { rows, separator } = parseCsv(text);
  const [header, ...rest] = rows;
  return header ? { name, header: header.slice(0, DATA_LIMITS.properties), rows: rest.slice(0, DATA_LIMITS.records), separator } : null;
}

const columnOf = (file: CsvFile, at: number): string[] => file.rows.map((row) => row[at] ?? '');

function freeName(base: string, taken: Set<string>): string {
  let name = base;
  let next = 2;
  while (taken.has(name.toLowerCase())) name = `${base} ${next++}`;
  taken.add(name.toLowerCase());
  return name;
}

/** The first column is the title; each other gets the type its values fit, and its choices. */
export function newColumns(file: CsvFile): Property[] {
  const taken = new Set<string>();
  return file.header.map((given, at) => {
    const name = freeName(given.trim() || `Column ${at + 1}`, taken);
    if (at === 0) return { id: 'title', name, type: 'title' };
    const values = columnOf(file, at);
    return retyped({ id: newId(), name, type: 'text' }, guessType(values), values.filter(Boolean), newId);
  });
}

/** The properties a column goes to by its name, the first to the title when none is called so. */
export function matched(file: CsvFile, properties: readonly Property[]): (string | null)[] {
  const found = file.header.map((name) => properties.find((property) => property.name.toLowerCase() === name.trim().toLowerCase())?.id ?? null);
  const title = properties.find((property) => property.type === 'title')?.id ?? null;
  if (title !== null && !found.includes(title) && found[0] === null) found[0] = title;
  return found;
}

/** The columns with the options that their values ask for. */
export function withChoices(file: CsvFile, columns: readonly (Property | null)[]): (Property | null)[] {
  return columns.map((property, at) => {
    if (!property || (property.type !== 'select' && property.type !== 'multi_select')) return property;
    return retyped(property, property.type, columnOf(file, at).filter(Boolean), newId);
  });
}

export function tableFrom(file: CsvFile, columns: readonly Property[]): { def: TableDef; records: { id: string; values: Record<string, Value> }[]; imported: Imported } {
  const imported = importRows(columns, file.rows);
  const group = columns.find((property) => property.type === 'select' || property.type === 'status')?.id;
  const def = { name: file.name.replace(/\.(?:csv|tsv|txt)$/i, '').slice(0, DATA_LIMITS.name) || 'Imported', properties: columns, views: newViews(group) };
  return { def, records: imported.rows.map((values) => ({ id: newId(), values })), imported };
}

/** The batches that add the rows to a table: first the options that are new. */
export function addOps(file: CsvFile, columns: readonly (Property | null)[], had: readonly Property[]): TableOp[][] {
  const changed = columns.filter((property): property is Property => property !== null && (property.options?.length ?? 0) > (had.find((one) => one.id === property.id)?.options?.length ?? 0));
  const ops: TableOp[] = [...changed.map((property): TableOp => ({ op: 'put_property', property })), ...importRows(columns, file.rows).rows.map((values): TableOp => ({ op: 'add', id: newId(), values }))];
  const batches: TableOp[][] = [];
  for (let from = 0; from < ops.length; from += DATA_LIMITS.ops) batches.push(ops.slice(from, from + DATA_LIMITS.ops));
  return batches;
}
