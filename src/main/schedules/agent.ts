// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agent a scheduled task runs as. Saving the agent of a task approves it with the permissions it has then
// (agentApproval): a later change of the agent that widens them does not reach the task until it is saved again. A task
// whose prompt a session wrote runs with the folder's permissions, or stricter ones of the agent, whatever was approved (app/agents-wiring.ts).

import { strictest, type AgentProfile, type AgentToolGroup } from '../../../shared/src/agent-profile';
import { readApproval } from '../agents/launch-policy';

type Scheduled = Pick<AgentProfile, 'name' | 'cli' | 'status' | 'approved' | 'permissions'>;

type ProfileReader = (profileId: string) => Scheduled | null;

let reader: ProfileReader | null = null;

const profileOf: ProfileReader = (profileId) => reader?.(profileId) ?? null;

/** Who knows the agents: app/agents-wiring.ts, as the app starts. */
export function onScheduleAgent(known: ProfileReader): void {
  reader = known;
}

export const agentCliOf = (profileId: string | null | undefined): string | null => (profileId ? (profileOf(profileId)?.cli ?? null) : null);

interface AgentColumns {
  agentProfileId: string | null;
  agentApproval: string | null;
}

type ColumnsResult = { error: string; columns?: undefined } | { error?: undefined; columns: AgentColumns };

/** The columns of a task that is saved with this agent, or why it cannot be. */
export function agentColumns(given: unknown, toolLimit: AgentToolGroup[] | null = null): ColumnsResult {
  if (given === undefined || given === null || given === '') return { columns: { agentProfileId: null, agentApproval: null } };
  const id = typeof given === 'string' ? given : '';
  const profile = id ? profileOf(id) : null;
  if (!profile) return { error: 'This agent was deleted. Choose another one.' };
  if (profile.status === 'archived') return { error: `The agent ${profile.name} is archived. Restore it first.` };
  if (!profile.approved) return { error: `The agent ${profile.name} waits for your approval.` };
  const approval = JSON.stringify({ by: 'user', permissions: profile.permissions, toolLimit });
  return { columns: { agentProfileId: id, agentApproval: approval } };
}

/**
 * The limit of a session that planned the task stays while the task keeps its agent and its prompt: saving anything else
 * of it does not widen what that session asked for.
 */
export function keptLimit(row: { prompt: string; agentProfileId?: string | null; agentApproval?: string | null }, patch: { agentProfileId?: unknown; prompt?: unknown }): AgentToolGroup[] | null {
  const isSamePrompt = typeof patch.prompt !== 'string' || patch.prompt.trim() === row.prompt.trim();
  if (patch.agentProfileId !== row.agentProfileId || !isSamePrompt) return null;
  return readApproval(row.agentApproval ?? null)?.toolLimit ?? null;
}

/** Whether the agent may do more today than what was approved with the task. */
function isWider(approval: string | null, today: Scheduled['permissions']): boolean {
  const approved = readApproval(approval)?.permissions;
  return !!approved && JSON.stringify(strictest(approved, today)) !== JSON.stringify(strictest(today, today));
}

/** What a task shows of its agent; nothing for a task without one. */
export function agentFields({ agentProfileId, agentApproval = null }: Partial<AgentColumns>, isSessionsPrompt: boolean) {
  if (!agentProfileId) return {};
  const profile = profileOf(agentProfileId);
  const wider = profile && isWider(agentApproval, profile.permissions) ? { agentNote: 'wider' as const } : {};
  return { agentProfileId, agentName: profile?.name ?? null, ...(isSessionsPrompt ? { agentNote: 'session' as const } : wider) };
}
