// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with an agent of Settings › Agents & Squads. One of the catalog becomes the user's before it changes.
import { useAgentSend } from '@/agents/api';
import { useOneAtATime } from '@/agents/roster/useAgentCommands';
import { openAgentPage } from '@/agents/routes';
import { askFirst } from '@/agents/squads/useSquadCommands';
import type { AgentTabKey } from '@/agents/tabs';
import type { SheetOption } from '@/components/Sheet';
import { restoreAgentQuestion, type ListedAgent } from '@axiboard/shared/agents-squads-text';

export function useListedAgent() {
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const idOf = async ({ row, agent }: ListedAgent): Promise<string | undefined> => row?.id ?? (agent ? (await send('adopt-catalog-agent', [agent.id]))?.id : undefined);
  /** Its page at a tab, where that is changed. */
  const openAt = (one: ListedAgent, tab: AgentTabKey) =>
    once(async () => {
      const id = await idOf(one);
      if (id) openAgentPage(id, tab);
    });
  const setCallable = (one: ListedAgent, callable: boolean) =>
    once(async () => {
      const id = await idOf(one);
      if (id) await send('update-agent-profile', [id, { callable }]);
    });
  const agentMenu = (one: ListedAgent): SheetOption[] => {
    const { row, name, isChanged } = one;
    const restore = row && isChanged ? [{ label: 'Restore…', disabled: busy, onPress: () => askFirst(restoreAgentQuestion(name), () => once(() => send('restore-default-agent', [row.id]))) }] : [];
    return [{ label: 'Name and description…', disabled: busy, onPress: () => openAt(one, 'settings') }, { label: 'Instructions…', disabled: busy, onPress: () => openAt(one, 'instructions') }, ...restore];
  };
  return { busy, setCallable, agentMenu };
}
