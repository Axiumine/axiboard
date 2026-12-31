// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { useCanEditAgents } from '@/agents/queries';
import { AgentPage } from '@/components/agents/roster/AgentPage';
import { AgentReadOnly } from '@/components/agents/roster/AgentReadOnly';
import { CatalogPage } from '@/components/agents/roster/CatalogPage';
import { catalogIdOf } from '@axiboard/shared/agent-catalog';

/** One agent: the desktop's tabs when it can be changed from here, else its page as it was, read only; or one of the catalog. */
export default function AgentScreen() {
  const { id, tab } = useLocalSearchParams<{ id: string; tab?: string }>();
  const canEdit = useCanEditAgents();
  const catalogId = catalogIdOf(id);
  if (catalogId !== null) return <CatalogPage key={id} id={catalogId} />;
  return canEdit ? <AgentPage key={id} id={id} asked={tab} /> : <AgentReadOnly id={id} />;
}
