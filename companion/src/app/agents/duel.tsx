// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { DuelScreen } from '@/components/agents/quality/DuelScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function DuelRoute() {
  const projectId = idParam(useLocalSearchParams<{ projectId?: string }>().projectId);
  return projectId ? <DuelScreen projectId={projectId} /> : <CannotOpen title="Try with two agents" />;
}
