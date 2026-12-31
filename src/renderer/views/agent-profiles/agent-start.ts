// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a new session with an agent is started with, from the popover, the dialogs and the menus: which agents can start,
// which comes first, what the form shows, and what is sent. Main decides what the agent brings: only what the user
// changed is sent beside the folder's settings.
import { agentLaunchOptions, type AgentCli, type AgentProfileRow } from '../../../../shared/src/agent-profile';
import * as SessionConfig from '../../../../shared/src/session-config';
import type { AgentDefaults } from '../../../common/ipc/agents-api';

type Values = Record<string, unknown>;

type Startable = Pick<AgentProfileRow, 'status' | 'approved'>;

/** The agents a session can start with: active and approved. */
export const startableAgents = <A extends Startable>(rows: readonly A[]): A[] => rows.filter((row) => row.status === 'active' && row.approved);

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

/** The options of a list of agents for a saved one that is not in it: without it the list would show "none". */
export function unavailableChoice(agents: readonly AgentProfileRow[], saved: string): { id: string; label: string } | null {
  const agent = saved ? agents.find((one) => one.id === saved) : undefined;
  return agent && !startableAgents([agent]).length ? { id: saved, label: `${agent.name} (cannot start)` } : null;
}

/** The default agent of the track, else of the project; null when there is none or it cannot be read. */
export async function readDefaultAgent(projectId: string | null | undefined, trackId: string | null | undefined): Promise<string | null> {
  if (!projectId) return null;
  try {
    return defaultAgentOf(await window.api.getAgentDefaults(projectId), trackId);
  } catch {
    return null;
  }
}

export function defaultAgentOf(defaults: AgentDefaults | null | undefined, trackId: string | null | undefined): string | null {
  return (trackId ? defaults?.tracks[trackId] : null) ?? defaults?.project ?? null;
}

/** The list with the default agent first, the others in their order. */
export function defaultFirst<A extends { id: string }>(agents: readonly A[], id: string | null): A[] {
  return [...agents.filter((agent) => agent.id === id), ...agents.filter((agent) => agent.id !== id)];
}

export interface FormSource {
  agent: Pick<AgentProfileRow, 'cli' | 'model' | 'effort' | 'permissions' | 'claudeConfigDir'>;
  cli: AgentCli;
  /** The folder's effective settings. */
  folder: Values;
  /** The Claude account of the project, which comes before the agent's. */
  projectAccount?: string | null | undefined;
}

/** What the form of a session with an agent shows before the user changes anything. */
export function agentFormDefaults({ agent, cli, folder, projectAccount }: FormSource): Values {
  const account = projectAccount || (cli === 'claude' ? agent.claudeConfigDir : '');
  return { ...folder, ...agentLaunchOptions(agent, cli), ...(account ? { claudeConfigDir: account } : {}) };
}

/** The settings of the folder a CLI reads, as a quick launch sends them. */
function folderOptions(cli: string, folder: Values): Values {
  const keys = SessionConfig.fieldsFor(cli).map((field) => field.key);
  return Object.fromEntries(keys.filter((key) => SessionConfig.own(folder, key)).map((key) => [key, folder[key]]));
}

/** What the session is started with: the folder's settings, what the user changed over them, and the agent. */
export function agentStartOptions(agentId: string, cli: string, folder: Values, changed: Values): Values {
  return { ...folderOptions(cli, folder), ...changed, runtime: cli, agentProfileId: agentId, ...(Object.keys(changed).length ? { agentOverrides: changed } : {}) };
}
