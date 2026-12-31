// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The members of window.api about the Axiboard tools of agents (main: src/main/agents/ipc-toolsets.ts).

import type { AgentToolSet } from '../../../shared/src/remote/dto-agents-profiles';
export type { AgentToolSet } from '../../../shared/src/remote/dto-agents-profiles';

export interface AgentGuideApi {
  getAgentToolSets(): Promise<AgentToolSet[]>;
}
