// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as rows of the menus: New session with one, and Continue in… with one. The list is the one the window
// already has; the default agents of a project are read before its menu opens, and kept until the agents change.
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import type { AgentDefaults } from '../../../common/ipc/agents-api';
import { defaultAgentOf, defaultFirst, startableAgents } from './agent-start';
import { agentColor, agentIcon } from './agent-look';
import { agentsData } from './agents-view-state';

export const agentMenuIcon = ({ icon, color }: Pick<AgentProfileRow, 'icon' | 'color'>, size = 14): string => `<span class="agp-menu-icon" style="--agp-color:${agentColor(color)}">${agentIcon(icon, size)}</span>`;

/** What was read of each project, for the list of agents it was read with. */
const read = new Map<string, { rows: readonly AgentProfileRow[]; defaults: AgentDefaults | null }>();

/** Whether the project's default agents must be read before its menu shows the agents in their order. */
export function needsDefaults(projectId: string): boolean {
  const { rows } = agentsData.get();
  return startableAgents(rows).length > 0 && read.get(projectId)?.rows !== rows;
}

export async function readDefaults(projectId: string): Promise<void> {
  const { rows } = agentsData.get();
  let defaults: AgentDefaults | null = null;
  try {
    defaults = await window.api.getAgentDefaults(projectId);
  } catch {
    // The menu shows the agents in the user's order.
  }
  read.set(projectId, { rows, defaults });
}

/** The agents that can start a session, the default of the track or project first. */
export function menuAgents(projectId?: string | null, trackId?: string | null): AgentProfileRow[] {
  const agents = startableAgents(agentsData.get().rows);
  const defaults = projectId ? read.get(projectId)?.defaults : null;
  return defaultFirst(agents, defaultAgentOf(defaults, trackId));
}

/** The default agent of the project when it can start a session, else none. */
export function defaultMenuAgent(projectId: string): AgentProfileRow | undefined {
  const id = defaultAgentOf(read.get(projectId)?.defaults, null);
  return startableAgents(agentsData.get().rows).find((agent) => agent.id === id);
}

export interface AgentMenuRow {
  label: string;
  icon: string;
  onClick: () => void;
}

export function agentMenuRows(agents: readonly AgentProfileRow[], pick: (agent: AgentProfileRow) => void): AgentMenuRow[] {
  return agents.map((agent) => ({ label: agent.name, icon: agentMenuIcon(agent), onClick: () => pick(agent) }));
}

/**
 * The "Continue in…" row of a session's menu: with agents, a submenu that goes to another session as it is, or with one
 * of them. `open` gets the agent picked, or nothing.
 */
export function continueItem<Base extends { label: string }>(base: Base, open: (agentId?: string) => void) {
  const agents = menuAgents();
  if (!agents.length) return { ...base, onClick: () => open() };
  return { ...base, submenu: [{ label: 'Another session…', onClick: () => open() }, { sep: true as const }, ...agentMenuRows(agents, (agent) => open(agent.id))] };
}
