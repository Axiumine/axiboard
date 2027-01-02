// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which part of Axiboard each tool of a session belongs to, and what a session may use of them. Every tool is in one set
// and in one only: a tool that is in none is refused, so that whoever adds one must put it in a set.
//
// The limit of a session is the one saved when it started, cut to the parts its agent has today, at every call. A session
// also keeps the limits of those that started it, so that it cannot get round its own by starting another. It does not
// limit the shell.

import { AGENT_TOOL_GROUPS, type AgentSessionLink, type AgentToolGroup } from '../../../shared/src/agent-profile';

/** `own`: an agent's memory and skills, which every session of an agent has, whatever else it may use. */
export type ToolSet = AgentToolGroup | 'own';

/**
 * `read` also has what any session needs to answer the one that started it: its squad's messages, status and claims,
 * and what it tells the user.
 */
const TOOLS_OF: Readonly<Record<ToolSet, readonly string[]>> = {
  read: [
    'list_projects',
    'list_sessions',
    'read_session',
    'wait_for_sessions',
    'read_axiboard',
    'search_sessions',
    'search_actions',
    'read_activity',
    'read_action',
    'read_tasks',
    'list_agents',
    'read_guide',
    'read_workboard',
    'read_tables',
    'ui_reference',
    'show_ui',
    'open_in_axiboard',
    'send_message',
    'read_messages',
    'set_status',
    'claim_files',
    'release_files',
    'notify_user',
  ],
  plan: ['read_plan', 'update_plan', 'update_workboard', 'update_tables'],
  sessions: ['start_session', 'stop_session', 'wait_until', 'ask_agent', 'agent_brief', 'update_sessions', 'schedule_task', 'update_schedules'],
  projects: ['update_project', 'undo_change', 'add_project_folder', 'detach_project_folder', 'run_task', 'land', 'landing_status', 'wait_for_landing', 'take_failure', 'withdraw', 'update_from_main', 'update_agent'],
  devices: ['list_devices', 'send_to_devices'],
  screen: ['look_at_screen', 'annotate_screen'],
  own: ['agent_memory', 'agent_skills'],
};

const isToolSet = (set: string): set is ToolSet => Object.hasOwn(TOOLS_OF, set);
const SET_OF: ReadonlyMap<string, ToolSet> = new Map(
  Object.keys(TOOLS_OF)
    .filter(isToolSet)
    .flatMap((set) => TOOLS_OF[set].map((name) => [name, set] as const)),
);

/** The tools of a set, as the settings of an agent list them. */
export const toolsOfSet = (set: ToolSet): readonly string[] => TOOLS_OF[set];

/** The set of a tool, or undefined for one that is in none. */
export const toolSetOf = (name: string): ToolSet | undefined => SET_OF.get(name);

export interface ToolLimitSources {
  linkOf: (sessionId: string) => Pick<AgentSessionLink, 'profileId' | 'toolLimit'> | null;
  /** The parts an agent has today: null for all, undefined when the agent is gone. */
  groupsOf: (profileId: string) => readonly AgentToolGroup[] | null | undefined;
  /** Who started a session, who started that one, and so on. */
  launchersOf: (sessionId: string) => readonly string[];
}

/** The parts of Axiboard a session may use; null for all. */
export function toolLimitOf(sessionId: string, { linkOf, groupsOf, launchersOf }: ToolLimitSources): AgentToolGroup[] | null {
  const limits = [sessionId, ...launchersOf(sessionId)].flatMap((id) => {
    const link = linkOf(id);
    return link ? [link.toolLimit, groupsOf(link.profileId) ?? null] : [];
  });
  const held = limits.filter((limit) => limit !== null);
  return held.length ? AGENT_TOOL_GROUPS.filter((group) => held.every((limit) => limit.includes(group))) : null;
}

/** Whether a session with this limit, of an agent or not, may use a tool. One that is in no set is lost only to who has a limit. */
export function isToolAllowed(name: string, limit: readonly AgentToolGroup[] | null, isOfAgent: boolean): boolean {
  const set = toolSetOf(name);
  if (set === 'own') return isOfAgent;
  return limit === null || (set !== undefined && limit.includes(set));
}
