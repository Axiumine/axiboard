// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents to pick from for a review or a role, and how one that was picked reads.
import type { AgentProfileRow } from '@axiboard/shared/agent-profile';
import { startableAgents, unavailableChoice } from '@axiboard/shared/agents-actions-start';
import type { Choice } from '../../ui/contract';
import { runsWith } from '../agents/model';
import { plainText } from '../../ui/plain-text';

/** The name of the agent of this id, with what is wrong with it. */
export function agentName(agents: readonly AgentProfileRow[], id: string): string {
  const found = unavailableChoice(agents, id)?.label ?? agents.find((agent) => agent.id === id)?.name ?? 'an agent that is gone';
  return plainText(found);
}

/** The agents that can start a session, after the choice of nobody; the one saved stays shown though it cannot. */
export function agentChoices(agents: readonly AgentProfileRow[], saved: string, none: string): Choice[] {
  const gone = unavailableChoice(agents, saved);
  const kept = gone ? [{ id: gone.id, title: plainText(gone.label) }] : [];
  return [{ id: '', title: none }, ...kept, ...startableAgents(agents).map((agent) => ({ id: agent.id, title: plainText(agent.name), detail: runsWith(agent) }))];
}
