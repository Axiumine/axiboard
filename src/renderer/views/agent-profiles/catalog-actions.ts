// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with an agent of the catalog: each needs a profile, so the agent becomes the user's first. The page stays
// the catalog's until the agent works (AgentList.tsx follows it then), so that a menu keeps the button it opened under.
import { catalogRef, type CatalogAgentRow } from '../../../../shared/src/agent-catalog';
import type { AgentProfile } from '../../../../shared/src/agent-profile';
import { newSessionWithAgent } from './agent-actions';
import { loadAgents } from './agents-store';
import { openAgentPage } from './agents-page';
import { changing } from './changing';

/** Runs `next` with the profile of the agent, once it is in the list. */
export async function withCatalogAgent({ id }: Pick<CatalogAgentRow, 'id'>, next: (profile: AgentProfile) => void): Promise<void> {
  const profile = await changing(() => window.api.adoptCatalogAgent(id));
  if (!profile) return;
  await loadAgents();
  next(profile);
}

/** The place of a button, for a menu: the row it is on may be drawn again, as the profile's, before the menu opens. */
function placeOf(button: Element): Element {
  const rect = button.getBoundingClientRect();
  const place = button.ownerDocument.createElement('span');
  place.getBoundingClientRect = () => rect;
  return place;
}

export function newSessionFromCatalog(agent: CatalogAgentRow, anchor: Element): void {
  const place = placeOf(anchor);
  void withCatalogAgent(agent, (profile) => newSessionWithAgent(profile, place));
}

export const customizeFromCatalog = (agent: CatalogAgentRow): void => void withCatalogAgent(agent, ({ id }) => openAgentPage(id, 'instructions'));

/** "From the catalog…" of a menu, in any window: the Agents tab on its Catalog list, with no agent picked. */
export const openCatalog = (): void => openAgentPage(catalogRef(''));
