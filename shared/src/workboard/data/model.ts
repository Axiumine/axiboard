// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// model.ts — a table of a project's Workboard: its properties, its views and its records. A property has an id that never
// changes, so that it can be renamed freely. A type or a kind of view that this version does not know is kept as it is.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

const PROPERTY_TYPES = ['title', 'text', 'number', 'checkbox', 'date', 'select', 'multi_select', 'status', 'url', 'file'] as const;
type PropertyType = (typeof PROPERTY_TYPES)[number];
const VIEW_TYPES = ['table', 'board', 'list'] as const;
type ViewType = (typeof VIEW_TYPES)[number];
const STATUS_GROUPS = ['todo', 'doing', 'done'] as const;
type StatusGroup = (typeof STATUS_GROUPS)[number];
const NUMBER_FORMATS = ['plain', 'grouped', 'percent', 'euro', 'dollar', 'pound'] as const;
type NumberFormat = (typeof NUMBER_FORMATS)[number];

interface Option {
  id: string;
  name: string;
  /** A colour of the Workboard (colors.ts). */
  color: string;
  /** Which of the three groups of a status it is in. */
  group?: StatusGroup;
}
interface Property {
  id: string;
  name: string;
  /** One of PROPERTY_TYPES; another is of a newer version and is shown as such. */
  type: string;
  options?: readonly Option[];
  format?: NumberFormat;
  /** A property of a source that cannot be written. */
  readOnly?: true;
}
/** A day, or a day and a time (YYYY-MM-DDTHH:MM, of no zone), with the end when it has one. */
interface DateValue {
  start: string;
  end?: string;
}
type Value = string | number | boolean | readonly string[] | DateValue;
type Values = Readonly<Record<string, Value>>;

interface Rule {
  property: string;
  op: string;
  value?: unknown;
}
interface Filter {
  match: 'all' | 'any';
  rules: readonly Rule[];
}
interface Sort {
  property: string;
  dir: 'asc' | 'desc';
}
interface View {
  id: string;
  name: string;
  /** One of VIEW_TYPES; another is of a newer version and is shown as such. */
  type: string;
  filter?: Filter;
  sorts?: readonly Sort[];
  group?: string;
  hidden?: readonly string[];
  /** The columns from the left; a property that is not here comes after, in the order of the table. */
  columns?: readonly string[];
  widths?: Readonly<Record<string, number>>;
}
/** What a table is, without what is in it. */
interface TableDef {
  name: string;
  properties: readonly Property[];
  views: readonly View[];
}
/** `ver` grows at each change of the record; `order` is its place when nothing sorts (order.ts). */
interface TableRecord {
  id: string;
  order: string;
  ver: number;
  values: Values;
  /** The agent that added it. */
  by?: string;
}

const DATA_LIMITS = {
  tables: 100,
  records: 20_000,
  properties: 60,
  options: 200,
  views: 30,
  rules: 20,
  sorts: 5,
  name: 120,
  text: 10_000,
  /** The operations of one batch. */
  ops: 200,
} as const;

export type { DateValue, Filter, NumberFormat, Option, Property, PropertyType, Rule, Sort, StatusGroup, TableDef, TableRecord, Value, Values, View, ViewType };
export { DATA_LIMITS, NUMBER_FORMATS, PROPERTY_TYPES, STATUS_GROUPS, VIEW_TYPES };
