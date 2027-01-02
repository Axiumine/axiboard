// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the agents and the squads of a repository, a part of AGENTS_TABLE (api-table-agents.ts).
// Their handlers are in src/main/agents/repository/ipc.ts, their types in agents-repository-api.d.ts.

export const AGENTS_REPOSITORY_TABLE = {
  getRepositoryAgents: { kind: 'invoke', channel: 'get-repository-agents', args: [] },
  lookAtRepositoryItem: { kind: 'invoke', channel: 'look-at-repository-item', args: ['repository', 'what', 'id', 'replace'] },
  importRepositoryItem: { kind: 'invoke', channel: 'import-repository-item', args: ['token'] },
  previewRepositoryWrite: { kind: 'invoke', channel: 'preview-repository-write', args: ['repository', 'what', 'id'] },
  writeRepositoryFiles: { kind: 'invoke', channel: 'write-repository-files', args: ['token'] },
  stopFollowingRepository: { kind: 'invoke', channel: 'stop-following-repository', args: ['what', 'id'] },
} as const;
