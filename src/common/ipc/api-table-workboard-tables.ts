// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the tables of the Workboard, a part of WORKBOARD_TABLE (api-table-workboard.ts). Their
// handlers are in src/main/workboard/tables/ipc.ts, their types in workboard-tables-api.d.ts.

export const WORKBOARD_TABLES_TABLE = {
  getWorkboardTables: { kind: 'invoke', channel: 'get-workboard-tables', args: ['projectId'] },
  manageWorkboardTables: { kind: 'invoke', channel: 'manage-workboard-tables', args: ['projectId', 'request'] },
  getWorkboardTable: { kind: 'invoke', channel: 'get-workboard-table', args: ['projectId', 'tableId', 'page'] },
  changeWorkboardTable: { kind: 'invoke', channel: 'change-workboard-table', args: ['projectId', 'tableId', 'ops'] },
  getWorkboardTableHistory: { kind: 'invoke', channel: 'get-workboard-table-history', args: ['projectId', 'tableId'] },
  onWorkboardTablesChanged: { kind: 'on', channel: 'workboard-tables-changed', args: ['change'] },
} as const;
