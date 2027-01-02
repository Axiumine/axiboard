// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// table.ts — the widget that shows a table of the project, or what of Axiboard is shown as one, in one of its views. What
// is in it stays in the table: the widget says which one.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { record, string } from '../fields';
import type { WidgetData, WidgetDef } from './widget';
import { textOf } from './widget';

const dataCheck = record({ table: string(80, 1) }, { view: string(64, 1), name: string(120) });
const nameOf = (data: WidgetData): string => textOf(data, 'name') || 'Table';

const table: WidgetDef<'table'> = {
  id: 'table',
  title: 'Table',
  about: 'A table, board or list of records of the project, or of its plan',
  group: 'data',
  icon: 'table',
  size: [560, 340],
  min: [300, 180],
  version: 1,
  check: (data) => dataCheck(data, 'table'),
  summary: nameOf,
  markdown: (data) => `Table: ${nameOf(data)}`,
  agent: { fields: 'table (a name or id of read_tables, "Plan" too), and view (a name) if not the first', keys: ['table', 'view'], changes: [], example: { add: 'table', table: 'Release checklist', view: 'Board' } },
  edits: 'beside',
};

export { table };
