// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api of the software factory. Part of API_TABLE (api-table.ts), in a file of its own.

export const FACTORY_TABLE = {
  // The software factory (src/main/factory/ipc.ts, src/common/ipc/factory-api.d.ts).
  getFactoryState: { kind: 'invoke', channel: 'get-factory-state', args: ['projectId'] },
  getFactoryWorkItems: { kind: 'invoke', channel: 'get-factory-work-items', args: ['projectId', 'source'] },
  factoryAction: { kind: 'invoke', channel: 'factory-action', args: ['projectId', 'action'] },
  saveFactorySettings: { kind: 'invoke', channel: 'save-factory-settings', args: ['projectId', 'patch'] },
  readFactoryJobFile: { kind: 'invoke', channel: 'read-factory-job-file', args: ['projectId', 'jobId', 'name'] },
  factoryPreflight: { kind: 'invoke', channel: 'factory-preflight', args: ['projectId', 'folder'] },
  askFactory: { kind: 'invoke', channel: 'ask-factory', args: ['projectId', 'text'] },
  factoryModels: { kind: 'invoke', channel: 'factory-models', args: ['provider', 'options'] },
  onFactoryChanged: { kind: 'on', channel: 'factory-changed', args: ['projectId'] },
} as const;
