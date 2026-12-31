// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api about the Axiboard tools of agents (main: src/main/agents/ipc-toolsets.ts).

import type { AgentToolGroup } from '../../../shared/src/agent-profile';

/** A part of Axiboard and the tools it has, each with what it does. */
export interface AgentToolSet {
  group: AgentToolGroup;
  tools: { name: string; what: string }[];
}

export interface AgentGuideApi {
  getAgentToolSets(): Promise<AgentToolSet[]>;
}
