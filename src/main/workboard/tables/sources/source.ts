// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// One shape for what of Axiboard is shown as a table: its properties and views, its records read where they are (never
// copied), and for some a way to change them, through the store that has them.
import type { TableChangeAnswer } from '../../../../../shared/src/workboard/data/answers';
import type { Option, Property, TableDef, TableRecord, Value, View } from '../../../../../shared/src/workboard/data/model';
import type { TableOp } from '../../../../../shared/src/workboard/data/ops';
import { SOURCE_NAMES, type SourceId } from '../../../../../shared/src/workboard/data/sources';
import { between, manyBetween } from '../../../../../shared/src/workboard/order';

export interface SourceRead {
  def: TableDef;
  records: TableRecord[];
  /** Why there is nothing, or not all of it. */
  notice?: string | undefined;
}

export interface Source {
  id: SourceId;
  read(projectId: string): SourceRead | Promise<SourceRead>;
  /** How many records, where that costs little. */
  count?(projectId: string): number;
  change?(projectId: string, ops: readonly TableOp[]): TableChangeAnswer;
}

/** A property of a source that is only read. */
export const fixed = (id: string, name: string, type: string, options?: readonly Option[]): Property => ({ id, name, type, readOnly: true, ...(options && { options }) });

export const optionsOf = (names: readonly (readonly [id: string, name: string, color: string])[]): Option[] => names.map(([id, name, color]) => ({ id, name, color }));

/** The definition of a source: a table view, and the views it adds. */
export const sourceDef = (id: SourceId, properties: readonly Property[], views: readonly View[] = [{ id: 'table', name: 'Table', type: 'table' }]): TableDef => ({ name: SOURCE_NAMES[id], properties, views });

export interface Row {
  id: string;
  values: Record<string, Value | undefined | null>;
}

const filled = (values: Row['values']): Record<string, Value> => Object.fromEntries(Object.entries(values).filter((entry): entry is [string, Value] => entry[1] !== undefined && entry[1] !== null && entry[1] !== ''));

/** Records in the order the rows come in, with no version: a source says itself when it changes. */
export function recordsOf(rows: readonly Row[]): TableRecord[] {
  const orders = manyBetween('', '', rows.length);
  return rows.map(({ id, values }, index) => ({ id, order: orders[index] ?? between('', ''), ver: 0, values: filled(values) }));
}

/** The day of a time, and its hour and minute, on the clock of this computer. */
export function localMoment(time: string | number | null | undefined): { start: string } | undefined {
  const date = time === null || time === undefined || time === '' ? null : new Date(time);
  if (!date || Number.isNaN(date.getTime())) return undefined;
  const two = (value: number): string => String(value).padStart(2, '0');
  return { start: `${date.getFullYear()}-${two(date.getMonth() + 1)}-${two(date.getDate())}T${two(date.getHours())}:${two(date.getMinutes())}` };
}
