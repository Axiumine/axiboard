// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The catalog of ready agents as the Agents tab shows it: the list main has, which of the lists is on screen, and
// the areas that are open. An agent of the catalog is picked by its reference ('catalog:<id>') until it has worked.
import { catalogIdOf, type AgentCatalogList } from '../../../../shared/src/agent-catalog';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { firstList, type AgentsListId } from '../../../../shared/src/agents-catalog-list';
import { ObservableValue } from '../../state/observable';

export const AGENTS_LIST_KEY = 'agentsList';

export const NO_CATALOG: AgentCatalogList = { areas: [], agents: [] };

/** null until it is read. One that cannot be read is empty: the user's agents are there without it. */
export const agentCatalog = new ObservableValue<AgentCatalogList | null>(null);
/** The list the user picked; null until they do. */
export const agentsList = new ObservableValue<AgentsListId | null>(null);
export const openAreas = new ObservableValue<ReadonlySet<string>>(new Set());

export async function loadCatalog(): Promise<void> {
  try {
    const catalog = await window.api.getAgentCatalog();
    agentCatalog.set('error' in catalog ? NO_CATALOG : catalog);
  } catch {
    agentCatalog.set(NO_CATALOG);
  }
}

/** The list kept from the last time. */
export function loadAgentsList(): void {
  const kept = localStorage.getItem(AGENTS_LIST_KEY);
  agentsList.set(kept === 'catalog' || kept === 'used' || kept === 'squads' ? kept : null);
}

export function showList(list: AgentsListId): void {
  agentsList.set(list);
  localStorage.setItem(AGENTS_LIST_KEY, list);
}

export const listShown = (picked: AgentsListId | null, rows: readonly AgentProfileRow[]): AgentsListId => picked ?? firstList(rows);

export function toggleArea(id: string): void {
  const next = new Set(openAreas.get());
  if (!next.delete(id)) next.add(id);
  openAreas.set(next);
}

/** Whether what is picked is this agent: by its id, or by the place in the catalog it was made from. */
export function isPicked(picked: string | null, { id, catalogId }: Pick<AgentProfileRow, 'id' | 'catalogId'>): boolean {
  if (picked === null) return false;
  return picked === id || (catalogId !== null && catalogIdOf(picked) === catalogId);
}
