// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a session names by its slug: one of the user's that sessions may call, or one of the catalog, which becomes
// the user's by being called.

import type { AgentCatalogList } from '../../../shared/src/agent-catalog';
import type { AgentProfile } from '../../../shared/src/agent-profile';
import { refuse } from '../session-control-messages';
import type { AgentProfiles } from './service';

type Agents = Pick<AgentProfiles, 'store' | 'catalog' | 'adopt'>;
type WithSquads = Agents & Pick<AgentProfiles, 'squads'>;

/** The agents a session may see: the ones at work, that the user approved and lets other sessions call. */
export const callableAgents = (profiles: readonly AgentProfile[]): AgentProfile[] => profiles.filter(({ status, approved, callable }) => status === 'active' && approved && callable);

/** The one of these with this slug, or the call ends. */
export function agentNamed(profiles: readonly AgentProfile[], slug: string): AgentProfile {
  return callableAgents(profiles).find((profile) => profile.slug === slug) ?? refuse(`There is no agent "${slug}" that sessions may call. list_agents lists them.`);
}

/** With the catalog too. An agent the user has under that slug is never passed over for one of the catalog. */
export function calledAgent(agents: WithSquads, slug: string): AgentProfile {
  const profiles = agents.store.list();
  if (agents.squads.callable().some(({ id }) => id === slug)) refuse(`"${slug}" is a squad, not an agent. Call list_agents with "squad": "${slug}": it says who is in it and how to start them.`);
  if (profiles.some((profile) => profile.slug === slug) || !agents.catalog.has(slug)) return agentNamed(profiles, slug);
  const adopted = agents.adopt(slug);
  return callableAgents([adopted])[0] ?? refuse(`The user does not let sessions call ${adopted.name}.`);
}

/** The slug of the user's agent that is named so: its own, or that of the agent made of the one of the catalog. Nothing is made. */
export const slugOfNamed = ({ store }: Pick<Agents, 'store'>, name: string): string => (store.list().some(({ slug }) => slug === name) ? name : (store.ofCatalog(name)?.slug ?? name));

/** The catalog without the agents that are the user's already. One whose id is the slug of another agent could not be called. */
export function offeredByCatalog({ store, catalog }: Agents): AgentCatalogList {
  const taken = new Set(store.list().flatMap(({ catalogId, slug }) => [catalogId, slug]));
  const { areas, agents } = catalog.list();
  return { areas, agents: agents.filter(({ id }) => !taken.has(id)) };
}
