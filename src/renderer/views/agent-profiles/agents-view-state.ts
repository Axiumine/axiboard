// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Agents tab shows now: the list main sent, the agent and the tab of its page, the search and the order of the
// list. Plain values with no dependency, so that the shell (the search box, the back button) can read and set them.
import { catalogIdOf } from '../../../../shared/src/agent-catalog';
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { ObservableValue } from '../../state/observable';

export interface AgentsData {
  status: 'loading' | 'ready' | 'error';
  /** Active and archived, in the user's order. */
  rows: readonly AgentProfileRow[];
  error: string;
}

export type AgentsOrder = 'recent' | 'name';

export const AGENTS_ORDER_KEY = 'agentsOrder';
export const FIRST_AGENT_TAB = 'overview';

export const agentsData = new ObservableValue<AgentsData>({ status: 'loading', rows: [], error: '' });
export const selectedAgentId = new ObservableValue<string | null>(null);
export const agentTabId = new ObservableValue<string>(FIRST_AGENT_TAB);
export const agentsQuery = new ObservableValue('');
export const agentsOrder = new ObservableValue<AgentsOrder>('recent');

export function setAgentQuery(query: string): void {
  agentsQuery.set(query);
}

/** The order kept from the last time; anything else is Recent. */
export function loadAgentsOrder(): void {
  agentsOrder.set(localStorage.getItem(AGENTS_ORDER_KEY) === 'name' ? 'name' : 'recent');
}

export function setAgentsOrder(order: string): void {
  agentsOrder.set(order === 'name' ? 'name' : 'recent');
  localStorage.setItem(AGENTS_ORDER_KEY, agentsOrder.get());
}

/** Whether there is such an agent; one of the catalog always is. Until the list is read, nothing is said to be gone. */
export function hasAgent(id: string): boolean {
  if (catalogIdOf(id) !== null) return true;
  const { status, rows } = agentsData.get();
  return status !== 'ready' || rows.some((row) => row.id === id);
}
