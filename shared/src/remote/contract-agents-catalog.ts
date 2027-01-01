// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents, and the files a skill brings (the desktop's remote-agents-catalog.ts). A part of contract-agents.ts.

import type { AgentCatalogList, CatalogAgent } from '../agent-catalog';
import type { MentionAgent } from '../agent-mentions';
import type { AgentProfile } from '../agent-profile';
import type { AgentText, CatalogSkillText } from './dto-agents-catalog';
import type { AgentFailure } from './dto-agents-profiles';

type AgentCatalogMethods = {
  'adopt-catalog-agent': { params: [p1: string]; result: AgentProfile | AgentFailure };
  /** The agents a session may call (src/main/agents/mentions.ts). */
  'get-session-agents': { params: [p1: string]; result: MentionAgent[] };
  'get-agent-catalog': { params: []; result: AgentCatalogList | AgentFailure };
  'get-agent-skill-file': { params: [p1: string, p2: string, p3: boolean]; result: AgentText | AgentFailure };
  'get-catalog-agent': { params: [p1: string]; result: CatalogAgent | AgentFailure };
  'get-catalog-skill': { params: [p1: string]; result: CatalogSkillText | AgentFailure };
  'get-catalog-skill-file': { params: [p1: string, p2: string]; result: AgentText | AgentFailure };
};

export type { AgentCatalogMethods };
