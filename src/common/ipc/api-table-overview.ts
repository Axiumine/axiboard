// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Overview's members of window.api, a part of API_TABLE (api-table.ts).
// Their handlers are in src/main/overview/ipc.ts, their types in overview-api.d.ts.

export const OVERVIEW_TABLE = {
  getOverviewLayout: { kind: 'invoke', channel: 'get-overview-layout', args: ['projectId'] },
  saveOverviewLayout: { kind: 'invoke', channel: 'save-overview-layout', args: ['projectId', 'layout', 'revision'] },
  resetOverviewLayout: { kind: 'invoke', channel: 'reset-overview-layout', args: ['projectId'] },
  onOverviewLayoutChanged: { kind: 'on', channel: 'overview-layout-changed', args: ['projectId'] },
} as const;
