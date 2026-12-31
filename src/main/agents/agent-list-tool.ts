// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// list_agents: the user's agents that sessions may call and the ready ones of the catalog. The catalog has some two
// hundred, so without "area" or "search" it gives only their names, by area: what each is for comes when it is asked.
// A list makes no agent: one of the catalog becomes the user's when it is called (called-agent.ts).

import type { AgentCatalogList, CatalogAgentRow } from '../../../shared/src/agent-catalog';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { refuse } from '../session-control-messages';
import { READS, schema, text, type Tool } from '../tool-schema';
import { searchedAgents } from './agent-search';
import { callableAgents } from './called-agent';

const WORD_MAX = 100;

export const LIST_TOOL: Tool = {
  name: 'list_agents',
  description: 'The agents that sessions may call: the user\'s, each with its slug, name, role and CLI, and the names of the ready ones of Axiboard\'s catalog, by area. With "area" or "search", what each of those ready agents is for too: calling one makes it the user\'s.',
  inputSchema: schema({
    area: text('An area of the catalog, as the list without it names them: its ready agents, each with its role.', { minLength: 1, maxLength: WORD_MAX }),
    search: text('What the agent is needed for, in a few English words: the ready agents that match, the best first.', { minLength: 1, maxLength: WORD_MAX }),
  }),
  annotations: READS,
};

const NOTE = '"area" or "search" says what each ready agent is for.';

/** What a session can call: `ready` is the catalog without the agents that are the user's already. */
export interface AgentsToList {
  profiles: readonly AgentProfile[];
  ready: AgentCatalogList;
}

export interface ListQuery {
  area?: string;
  search?: string;
}

export const hasAgentToCall = ({ profiles, ready }: AgentsToList): boolean => callableAgents(profiles).length > 0 || ready.agents.length > 0;

const rowOf = ({ id, name, role, area }: CatalogAgentRow) => ({ agent: id, name, role, area });

/** The names of the ready agents under the id of their area. */
function namesByArea({ areas, agents }: AgentCatalogList): Record<string, string> {
  const named = areas.map(({ id }) => [id, agents.filter(({ area }) => area === id).map((agent) => agent.id)] as const);
  return Object.fromEntries(named.filter(([, ids]) => ids.length > 0).map(([id, ids]) => [id, ids.join(', ')]));
}

function ofArea({ areas, agents }: AgentCatalogList, area: string): AgentCatalogList {
  if (!areas.some(({ id }) => id === area)) refuse(`There is no area "${area}". The areas are: ${areas.map(({ id }) => id).join(', ')}.`);
  return { areas, agents: agents.filter((agent) => agent.area === area) };
}

export function listAgents({ profiles, ready }: AgentsToList, { area, search }: ListQuery) {
  const yours = callableAgents(profiles).map(({ slug, name, role, cli }) => ({ agent: slug, name, role, cli }));
  if (area === undefined && search === undefined) return ready.agents.length ? { yours, areas: namesByArea(ready), note: NOTE } : { yours };
  const within = area === undefined ? ready : ofArea(ready, area);
  return { yours, ready: (search === undefined ? within.agents : searchedAgents(within, search)).map(rowOf) };
}
