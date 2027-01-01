// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the lists of agents read beside the agents themselves: the ready ones of the catalog, the squads, the agents
// changed from the catalog's, and the sessions of the rows that are open.
import type { AgentCatalogList } from '@axiboard/shared/agent-catalog';
import type { SquadsState } from '@axiboard/shared/agent-squads';
import { useState } from 'react';
import type { Link } from '../../link/link';
import { messageOf, useEngineEvent, useLoaded, useShell, type Loaded } from '../../ui/hooks';
import { accepted } from '../../ui/attempt';
import { ask, CHANGES } from './data';
import type { Drawer } from './roster';

export const NO_CATALOG: AgentCatalogList = { areas: [], agents: [] };

/** It changes only with the app. One that cannot be read is empty: the user's agents are there without it. */
export function useCatalog(): Loaded<AgentCatalogList> {
  return useLoaded('agent-catalog', async (link) => (link.has('get-agent-catalog') ? accepted(await link.request('get-agent-catalog')) : NO_CATALOG));
}

const SQUAD_EVENTS = ['agent-squads-changed', 'agent-profiles-changed'] as const;

export function useSquads(): Loaded<SquadsState> {
  return useLoaded('agent-squads', async (link) => accepted(await link.request('get-agent-squads')), SQUAD_EVENTS);
}

/** The ids of the user's agents that are not as the catalog has them. */
export function useChangedAgents(): Loaded<string[]> {
  return useLoaded('changed-agents', async (link) => accepted(await link.request('get-changed-agents')), CHANGES);
}

async function readDrawer(link: Link, id: string): Promise<Drawer> {
  try {
    const { rows, total } = await ask(link, 'get-agent-sessions', id, 0);
    return { rows, total };
  } catch (error) {
    return { error: messageOf(error) };
  }
}

/** The rows that are open, each with its last sessions, read again when the agents change. */
export function useDrawers(): { drawers: ReadonlyMap<string, Drawer>; toggle: (id: string) => void } {
  const { link } = useShell();
  const [drawers, setDrawers] = useState<ReadonlyMap<string, Drawer>>(new Map());
  // A drawer closed meanwhile takes no answer.
  const put = (id: string, drawer: Drawer): void => setDrawers((was) => (was.has(id) ? new Map(was).set(id, drawer) : was));
  const read = (id: string): void => void readDrawer(link, id).then((drawer) => put(id, drawer));
  useEngineEvent(({ event }) => {
    if (event === 'agent-profiles-changed') for (const id of drawers.keys()) read(id);
  });
  const toggle = (id: string): void => {
    const opening = !drawers.has(id);
    setDrawers((was) => {
      const next = new Map(was);
      if (opening) next.set(id, 'reading');
      else next.delete(id);
      return next;
    });
    if (opening) read(id);
  };
  return { drawers, toggle };
}
