// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a scheduled task says of the agent it runs as. An older computer says nothing of agents.

import { SCHEDULE_AGENT_NOTES } from '@axiboard/shared/agents-actions-text';
import type { Schedule } from '@axiboard/shared/remote/dto';

/** "agent Night triage"; null for a task with no agent. */
export function scheduleAgentName({ agentProfileId, agentName }: Schedule): string | null {
  if (!agentProfileId) return null;
  return agentName ? `agent ${agentName}` : 'its agent was removed';
}

export const scheduleAgentNote = ({ agentNote }: Schedule): string | null => SCHEDULE_AGENT_NOTES[agentNote ?? ''] ?? null;
