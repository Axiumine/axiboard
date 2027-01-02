// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Workboard's members of window.api, a part of API_TABLE (api-table.ts). Their handlers are in
// src/main/workboard/ipc.ts, their types in workboard-api.d.ts. A widget has no member of its own: workboardWidget is for all.

import { WORKBOARD_TABLES_TABLE } from './api-table-workboard-tables';

export const WORKBOARD_TABLE = {
  ...WORKBOARD_TABLES_TABLE,
  getWorkboards: { kind: 'invoke', channel: 'get-workboards', args: ['projectId'] },
  manageWorkboards: { kind: 'invoke', channel: 'manage-workboards', args: ['projectId', 'request'] },
  getWorkboard: { kind: 'invoke', channel: 'get-workboard', args: ['projectId', 'boardId', 'since'] },
  changeWorkboard: { kind: 'invoke', channel: 'change-workboard', args: ['projectId', 'boardId', 'ops'] },
  getWorkboardHistory: { kind: 'invoke', channel: 'get-workboard-history', args: ['projectId', 'boardId'] },
  revertWorkboardChange: { kind: 'invoke', channel: 'revert-workboard-change', args: ['projectId', 'changeId'] },
  workboardWidget: { kind: 'invoke', channel: 'workboard-widget', args: ['projectId', 'request'] },
  addWorkboardAsset: { kind: 'invoke', channel: 'add-workboard-asset', args: ['projectId', 'name', 'bytes'] },
  readWorkboardAsset: { kind: 'invoke', channel: 'read-workboard-asset', args: ['projectId', 'path'] },
  onWorkboardChanged: { kind: 'on', channel: 'workboard-changed', args: ['change'] },
} as const;
