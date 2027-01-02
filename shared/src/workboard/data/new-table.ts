// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// new-table.ts — what a table is when it is made: a title, a status and a date, shown as a table, a board and a list.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Property, TableDef, View } from './model';

const newViews = (group: string | undefined): View[] => [{ id: 'v-table', name: 'Table', type: 'table' }, ...(group ? [{ id: 'v-board', name: 'Board', type: 'board', group }] : []), { id: 'v-list', name: 'List', type: 'list' }];

const STATUS: Property = {
  id: 'status',
  name: 'Status',
  type: 'status',
  options: [
    { id: 'todo', name: 'To do', color: 'gray', group: 'todo' },
    { id: 'doing', name: 'In progress', color: 'blue', group: 'doing' },
    { id: 'done', name: 'Done', color: 'green', group: 'done' },
  ],
};

const newTable = (name: string): TableDef => ({ name, properties: [{ id: 'title', name: 'Name', type: 'title' }, STATUS, { id: 'date', name: 'Date', type: 'date' }], views: newViews('status') });

export { newTable, newViews };
