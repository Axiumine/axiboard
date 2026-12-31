// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a scheduled task says of the agent it runs as. An older computer says nothing of agents.

import type { Schedule } from '@axiboard/shared/remote/dto';

const NOTES: Readonly<Record<string, string>> = {
  session: 'A session wrote this prompt or chose the agent: it runs with the folder’s permissions.',
  wider: 'The agent may do more today than when this task was saved. It keeps what was approved until it is saved again on the computer.',
};

/** "agent Night triage"; null for a task with no agent. */
export function scheduleAgentName({ agentProfileId, agentName }: Schedule): string | null {
  if (!agentProfileId) return null;
  return agentName ? `agent ${agentName}` : 'its agent was removed';
}

export const scheduleAgentNote = ({ agentNote }: Schedule): string | null => NOTES[agentNote ?? ''] ?? null;
