// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is done with an agent of the catalog: each needs a profile, so the agent becomes the user's first (the computer
// answers the same one each time). A second tap while it is on its way does nothing.

import { router, useNavigation } from 'expo-router';

import { useAgentSend } from '@/agents/api';
import { openAgentPage, openAsk } from '@/agents/routes';
import { queryClient } from '@/remote/query';
import type { AgentProfile } from '@axiboard/shared/agent-profile';
import { whyNotStartable } from '@axiboard/shared/agents-roster-list';
import { startSession, useOneAtATime } from './useAgentCommands';

export function useCatalogCommands() {
  const { busy, send } = useAgentSend();
  const once = useOneAtATime();
  const navigation = useNavigation();
  const adopt = (catalogId: string, next: (profile: AgentProfile) => void) =>
    once(async () => {
      const made = await send('adopt-catalog-agent', [catalogId]);
      if (!made) return;
      // New session looks its agent up in the list of those that can start: the one just made has to be in it.
      await queryClient.refetchQueries({ queryKey: ['agents'] });
      // Only over the screen it was asked from: the user may have gone on while it was made.
      if (navigation.isFocused()) next(made);
    });
  // One made before and put away since cannot start: its page says why.
  const call = (catalogId: string, start: (id: string) => void) => adopt(catalogId, (made) => (whyNotStartable(made) ? openAgentPage(made.id) : start(made.id)));
  return {
    busy,
    newSession: (catalogId: string) => call(catalogId, startSession),
    ask: (catalogId: string) => call(catalogId, (profileId) => openAsk({ profileId })),
    /** In place of the page of the catalog, so that Back goes to the list. */
    customize: (catalogId: string) => adopt(catalogId, (made) => router.replace({ pathname: '/agents/[id]', params: { id: made.id, tab: 'instructions' } })),
  };
}
