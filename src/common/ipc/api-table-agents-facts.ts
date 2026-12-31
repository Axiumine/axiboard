// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api for the facts about the agents' knowledge, a part of AGENTS_TABLE (api-table-agents.ts).
// Their handlers are in src/main/agents/facts-ipc.ts, their types in agents-facts-api.d.ts.

export const AGENTS_FACTS_TABLE = {
  getAgentRepositories: { kind: 'invoke', channel: 'get-agent-repositories', args: [] },
  checkAgentMemory: { kind: 'invoke', channel: 'check-agent-memory', args: ['id'] },
  verifyAgentMemory: { kind: 'invoke', channel: 'verify-agent-memory', args: ['entryId', 'keep'] },
  getAgentMemoryMove: { kind: 'invoke', channel: 'get-agent-memory-move', args: ['entryId', 'file'] },
  moveAgentMemory: { kind: 'invoke', channel: 'move-agent-memory', args: ['entryId', 'file', 'before'] },
  getAgentLearnings: { kind: 'invoke', channel: 'get-agent-learnings', args: ['id'] },
  proposeAgentNote: { kind: 'invoke', channel: 'propose-agent-note', args: ['id', 'note'] },
  getInvalidReferences: { kind: 'invoke', channel: 'get-invalid-references', args: ['projectId'] },
} as const;
