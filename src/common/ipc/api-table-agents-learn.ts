// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api that ask a model for a proposal about an agent, a part of the agents' table
// (api-table-agents.ts). Their handlers are in src/main/agents/learn-ipc.ts, their types in agents-learn-api.d.ts.

export const AGENTS_LEARN_TABLE = {
  prepareAgentLearn: { kind: 'invoke', channel: 'prepare-agent-learn', args: ['request'] },
  sendAgentLearn: { kind: 'invoke', channel: 'send-agent-learn', args: ['jobId'] },
  cancelAgentLearn: { kind: 'invoke', channel: 'cancel-agent-learn', args: ['jobId'] },
  applyAgentLearn: { kind: 'invoke', channel: 'apply-agent-learn', args: ['jobId', 'choice'] },
} as const;
