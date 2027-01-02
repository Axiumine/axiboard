// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A block of tab separated text pasted from a cell on: what does not fit its column is left as it is and counted.
import { parseCsv } from '../../../../../shared/src/workboard/data/csv';
import type { Property, TableRecord, Value } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { fromText } from '../../../../../shared/src/workboard/data/text';
import { DATA_LIMITS } from '../../../../../shared/src/workboard/data/model';
import { newId } from './editing';

interface Target {
  records: readonly TableRecord[];
  columns: readonly Property[];
  row: number;
  column: number;
}

/** Lines of cells apart by tabs, as a spreadsheet copies them; else one cell for each line. */
function rowsOf(text: string): string[][] {
  if (!text.includes('\t')) return parseCsv(text).rows;
  return text
    .replaceAll('\r', '')
    .replace(/\n$/, '')
    .split('\n')
    .map((line) => line.split('\t'));
}

function valuesOf(cells: readonly string[], columns: readonly Property[]): { values: Record<string, Value | null>; skipped: number } {
  const values: Record<string, Value | null> = {};
  let skipped = 0;
  for (const [at, text] of cells.entries()) {
    const property = columns[at];
    if (!property || property.readOnly) continue;
    const read = fromText(property, text);
    if ('error' in read) skipped += 1;
    else values[property.id] = read.value;
  }
  return { values, skipped };
}

/** The changes of a paste; the rows past the last record are new ones. A single cell is taken whole. */
export function pasteOps(text: string, { records, columns, row, column }: Target): { ops: TableOp[]; skipped: number } {
  const isOne = !text.includes('\t') && !text.replace(/\r?\n$/, '').includes('\n');
  const rows = isOne ? [[text.replace(/\r?\n$/, '')]] : rowsOf(text);
  let skipped = 0;
  const ops = rows.slice(0, DATA_LIMITS.ops).map((cells, at): TableOp => {
    const made = valuesOf(cells, columns.slice(column));
    skipped += made.skipped;
    const record = records[row + at];
    return record ? { op: 'set', id: record.id, values: made.values, ver: record.ver } : { op: 'add', id: newId(), values: made.values };
  });
  return { ops, skipped: skipped + Math.max(0, rows.length - DATA_LIMITS.ops) };
}
