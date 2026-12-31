// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a session can start with an agent. A leaf: the file window, which starts none, asks it too.
import type { AgentProfileRow } from '../../../../shared/src/agent-profile';

export type Startable = Pick<AgentProfileRow, 'id' | 'cli' | 'status' | 'approved'>;

/** Why a session cannot start with it, or '' when it can. */
export function whyNotStartable(agent: Startable): string {
  if (agent.status === 'archived') return 'This agent is archived.';
  return agent.approved ? '' : 'Approve this agent before its first session.';
}
