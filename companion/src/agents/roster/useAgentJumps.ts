// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The palette's jumps to each agent's page, as the desktop's.

import { useAgentRead } from '@/agents/api';
import { useAgents } from '@/agents/queries';
import { openAgentPage } from '@/agents/routes';
import type { PaletteCommand } from '@/palette/commands';

export function useAgentJumps(): PaletteCommand[] {
  const all = useAgentRead('get-agent-profiles', []);
  const startable = useAgents();
  // An older computer lists only those that can start.
  const agents: readonly { id: string; name: string }[] = all.data ?? startable.agents;
  return agents.map(({ id, name }) => ({ id: `agent:${id}`, label: `Go to agent ${name}`, group: 'Agents', run: () => openAgentPage(id) }));
}
