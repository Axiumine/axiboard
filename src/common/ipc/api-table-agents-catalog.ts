// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the catalog of ready agents, a part of AGENTS_TABLE (api-table-agents.ts).
// Their handlers are in src/main/agents/catalog-ipc.ts, their types in agents-catalog-api.d.ts.

export const AGENTS_CATALOG_TABLE = {
  getSessionAgents: { kind: 'invoke', channel: 'get-session-agents', args: ['sessionId'] },
  getAgentCatalog: { kind: 'invoke', channel: 'get-agent-catalog', args: [] },
  getCatalogAgent: { kind: 'invoke', channel: 'get-catalog-agent', args: ['id'] },
  getCatalogSkill: { kind: 'invoke', channel: 'get-catalog-skill', args: ['name'] },
  getCatalogSkillFile: { kind: 'invoke', channel: 'get-catalog-skill-file', args: ['name', 'path'] },
  adoptCatalogAgent: { kind: 'invoke', channel: 'adopt-catalog-agent', args: ['id'] },
  getAgentSkillFile: { kind: 'invoke', channel: 'get-agent-skill-file', args: ['skillId', 'path', 'isWaiting'] },
} as const;
