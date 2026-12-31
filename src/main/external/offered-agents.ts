// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The agents as they are reached from outside the windows: a paired device (remote-agents.ts), the apps outside
// Axiboard (client-sessions.ts) and the voice (voice/agent-words.ts). app/session-boot.ts offers them as the app starts;
// until then there are none. Only one that is active and that the user approved is ever given out here; a paired device
// reads and changes the others through remote-agents-profiles.ts.

import type { AgentProfile } from '../../../shared/src/agent-profile';
import type { AgentStartCheck } from '../agents/preflight';
import type { AgentProfiles } from '../agents/service';

export interface OfferedAgents {
  agents: Pick<AgentProfiles, 'store' | 'rows' | 'sessions' | 'defaults'>;
  preflight: Pick<AgentStartCheck, 'check'>;
}

let offered: OfferedAgents | null = null;

export function offerAgents(parts: OfferedAgents): void {
  offered = parts;
}

export const offeredAgents = (): OfferedAgents | null => offered;

const isStartable = ({ status, approved }: AgentProfile): boolean => status === 'active' && approved;

/** Those a session can be started with, in the user's order. */
export const startableAgents = (): AgentProfile[] => offered?.agents.store.list().filter(isStartable) ?? [];

/** Those an app outside Axiboard may start: its sessions always have the command guard, which only Claude Code takes. */
export const guardedAgents = (): AgentProfile[] => startableAgents().filter(({ cli }) => cli === 'claude');

export const startableAgent = (id: string): AgentProfile | null => startableAgents().find((profile) => profile.id === id) ?? null;
