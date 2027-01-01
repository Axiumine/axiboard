// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the squads of agents and for the JSON files, a part of AGENTS_TABLE
// (api-table-agents.ts). Their handlers are in src/main/agents/squads-ipc.ts, their types in agents-squads-api.d.ts.

export const AGENTS_SQUADS_TABLE = {
  getAgentSquads: { kind: 'invoke', channel: 'get-agent-squads', args: [] },
  saveAgentSquad: { kind: 'invoke', channel: 'save-agent-squad', args: ['id', 'fields'] },
  duplicateAgentSquad: { kind: 'invoke', channel: 'duplicate-agent-squad', args: ['id'] },
  deleteAgentSquad: { kind: 'invoke', channel: 'delete-agent-squad', args: ['id'] },
  restoreAgentSquad: { kind: 'invoke', channel: 'restore-agent-squad', args: ['id'] },
  restoreDefaultSquads: { kind: 'invoke', channel: 'restore-default-squads', args: [] },
  getChangedAgents: { kind: 'invoke', channel: 'get-changed-agents', args: [] },
  restoreDefaultAgent: { kind: 'invoke', channel: 'restore-default-agent', args: ['id'] },
  restoreDefaultAgents: { kind: 'invoke', channel: 'restore-default-agents', args: [] },
  exportAgentsFile: { kind: 'invoke', channel: 'export-agents-file', args: ['kind'] },
  getAgentsFile: { kind: 'invoke', channel: 'get-agents-file', args: ['kind', 'squadId'] },
  pickAgentsFile: { kind: 'invoke', channel: 'pick-agents-file', args: [] },
  readAgentsFile: { kind: 'invoke', channel: 'read-agents-file', args: ['text'] },
  importAgentsFile: { kind: 'invoke', channel: 'import-agents-file', args: ['token'] },
  onAgentSquadsChanged: { kind: 'on', channel: 'agent-squads-changed', args: [] },
} as const;
