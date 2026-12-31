// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which of the user's agents are not as the catalog has them any more, and all of those put back at once
// (service.ts, restoreDefault). What an agent learnt is no change of it.

import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentProfiles } from './service';

const KEPT = ['name', 'role', 'instructions', 'cli', 'model', 'effort', 'claudeConfigDir', 'permissions', 'toolGroups', 'callable', 'proposes', 'icon', 'color'] as const;

const said = (profile: AgentProfile): string => JSON.stringify(KEPT.map((key) => profile[key]));

function isChanged(agents: AgentProfiles, profile: AgentProfile): boolean {
  const shipped = agents.asShipped(profile);
  if (!shipped) return false;
  const { skills } = agents.catalog.agent(String(shipped.catalogId));
  return said(shipped) !== said(profile) || !skills.every((name) => agents.knowledge.skillBook.isInUse(profile.id, agents.catalog.skill(name).words));
}

/** The ids of the agents of the catalog that the user, or a file, changed. */
export const changedAgents = (agents: AgentProfiles): string[] =>
  agents.store
    .list()
    .filter((profile) => isChanged(agents, profile))
    .map(({ id }) => id);

/** Puts back all of those, and says how many. */
export function restoreDefaultAgents(agents: AgentProfiles): number {
  const changed = changedAgents(agents);
  agents.atOnce(() => {
    for (const id of changed) agents.restoreDefault(id);
  });
  return changed.length;
}
