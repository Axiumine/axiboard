// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The merge queue's members of window.api, a part of API_TABLE (api-table.ts).
// Their handlers are in src/main/merge-queue/ipc.ts, their types in merge-queue-api.d.ts.

export const MERGE_QUEUE_TABLE = {
  getMergeQueue: { kind: 'invoke', channel: 'get-merge-queue', args: ['projectId'] },
  getMergeQueueSetup: { kind: 'invoke', channel: 'get-merge-queue-setup', args: ['projectId'] },
  activateMergeQueue: { kind: 'invoke', channel: 'activate-merge-queue', args: ['projectId', 'request'] },
  deactivateMergeQueue: { kind: 'invoke', channel: 'deactivate-merge-queue', args: ['projectId'] },
  mergeQueueAction: { kind: 'invoke', channel: 'merge-queue-action', args: ['projectId', 'action'] },
  readMergeQueueLog: { kind: 'invoke', channel: 'read-merge-queue-log', args: ['projectId', 'entryId'] },
  openMergeQueueDashboard: { kind: 'invoke', channel: 'open-merge-queue-dashboard', args: ['projectId', 'size'] },
  sendMergeQueueDashboardInput: { kind: 'send', channel: 'merge-queue-dashboard-input', args: ['id', 'data'] },
  resizeMergeQueueDashboard: { kind: 'send', channel: 'resize-merge-queue-dashboard', args: ['id', 'size'] },
  closeMergeQueueDashboard: { kind: 'send', channel: 'close-merge-queue-dashboard', args: ['id'] },
  onMergeQueueChanged: { kind: 'on', channel: 'merge-queue-changed', args: ['projectId'] },
  onMergeQueueDashboardData: { kind: 'on', channel: 'merge-queue-dashboard-data', args: ['id', 'data'] },
  onMergeQueueDashboardExit: { kind: 'on', channel: 'merge-queue-dashboard-exit', args: ['id'] },
} as const;
