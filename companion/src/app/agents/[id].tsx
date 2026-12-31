// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { useCanEditAgents } from '@/agents/queries';
import { AgentPage } from '@/components/agents/roster/AgentPage';
import { AgentReadOnly } from '@/components/agents/roster/AgentReadOnly';

/** One agent: the desktop's tabs when it can be changed from here, else its page as it was, read only. */
export default function AgentScreen() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  return useCanEditAgents() ? <AgentPage key={id} id={id} asked={tab} /> : <AgentReadOnly id={id} />;
}
