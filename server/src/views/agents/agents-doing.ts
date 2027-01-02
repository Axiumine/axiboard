// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the open sessions of each agent do, as the desktop's dot and chip say it: one of them works, else one awaits
// something else than the user.
import { isAwaitingNow } from '../../ui/awaited';
import type { LiveSessions } from '../../ui/live-sessions';
import { sessionsOf } from '../../ui/sidebar-model';

export type AgentDoing = 'busy' | 'awaiting';

/** By the agent's id; none for an agent whose sessions do neither. */
export function agentsDoing(data: LiveSessions): ReadonlyMap<string, AgentDoing> {
  const doing = new Map<string, AgentDoing>();
  for (const { agentId, sessionId } of sessionsOf(data)) {
    if (!agentId) continue;
    if (data.live[sessionId]?.busy) doing.set(agentId, 'busy');
    else if (!doing.has(agentId) && isAwaitingNow(sessionId, data)) doing.set(agentId, 'awaiting');
  }
  return doing;
}
