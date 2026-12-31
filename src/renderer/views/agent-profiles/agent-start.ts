// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session with an agent is started with, from the popover, the dialogs and the menus: the agents and the
// default one as main has them now. The rest is in shared/, as the phone starts one the same way.
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';
import { defaultAgentOf, startableAgents } from '../../../../shared/src/agents-actions-start';

export * from '../../../../shared/src/agents-actions-start';

/** Every agent main has now; none when they cannot be read. */
export async function readAgentRows(): Promise<AgentProfileRow[]> {
  try {
    const rows = await window.api.getAgentProfiles();
    return Array.isArray(rows) ? rows : [];
  } catch {
    return [];
  }
}

/** Those a session can start with. */
export const readStartableAgents = async (): Promise<AgentProfileRow[]> => startableAgents(await readAgentRows());

/** The default agent of the track, else of the project; null when there is none or it cannot be read. */
export async function readDefaultAgent(projectId: string | null | undefined, trackId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  try {
    return defaultAgentOf(await window.api.getAgentDefaults(projectId), trackId);
  } catch {
    return null;
  }
}
