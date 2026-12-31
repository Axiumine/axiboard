// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The memory, the skills and the actions of one agent, for its tabs and its Overview.
import type { AgentAction, AgentMemory, AgentSkill } from '../../../../shared/src/agent-knowledge';
import { AGENT_MEMORY_BUDGET } from '../../../../shared/src/agent-knowledge';
import { useAgentData, type AgentData } from './agent-knowledge-data';

export interface AgentMemoryList {
  entries: AgentMemory[];
  used: number;
  budget: number;
}

const NO_MEMORY: AgentMemoryList = { entries: [], used: 0, budget: AGENT_MEMORY_BUDGET };
const NO_SKILLS: AgentSkill[] = [];
const NO_ACTIONS: AgentAction[] = [];

export const useAgentMemory = (id: string): AgentData<AgentMemoryList> => useAgentData<AgentMemoryList>(`memory:${id}`, () => window.api.getAgentMemory(id), NO_MEMORY);

export const useAgentSkills = (id: string): AgentData<AgentSkill[]> => useAgentData<AgentSkill[]>(`skills:${id}`, () => window.api.getAgentSkills(id), NO_SKILLS);

export const useAgentActions = (id: string): AgentData<AgentAction[]> => useAgentData<AgentAction[]>(`actions:${id}`, () => window.api.getAgentActions(id), NO_ACTIONS);
