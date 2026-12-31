// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api's members for the catalog of ready agents (src/main/agents/catalog-ipc.ts answers them), and for the files
// a skill brings.

import type { AgentCatalogList, CatalogAgent } from '../../../shared/src/agent-catalog';
import type { MentionAgent } from '../../../shared/src/agent-mentions';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentText, CatalogSkillText } from '../../../shared/src/remote/dto-agents-catalog';
export type { AgentText, CatalogSkillText } from '../../../shared/src/remote/dto-agents-catalog';

type Failed = { error: string };

export interface AgentCatalogApi {
  /** The agents a running session may call, the user's first: none while Axiboard's tools are off in it. */
  getSessionAgents(sessionId: string): Promise<MentionAgent[]>;
  /** It changes only with the app. */
  getAgentCatalog(): Promise<AgentCatalogList | Failed>;
  getCatalogAgent(id: string): Promise<CatalogAgent | Failed>;
  getCatalogSkill(name: string): Promise<CatalogSkillText | Failed>;
  getCatalogSkillFile(name: string, path: string): Promise<AgentText | Failed>;
  /** The profile of an agent of the catalog: the one there is, or one made now with its skills. It is not used by it. */
  adoptCatalogAgent(id: string): Promise<AgentProfile | Failed>;
  /** A file of a skill of an agent; with `isWaiting`, of the change that waits. */
  getAgentSkillFile(skillId: string, path: string, isWaiting: boolean): Promise<AgentText | Failed>;
}
