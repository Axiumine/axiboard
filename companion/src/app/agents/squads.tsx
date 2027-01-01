// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { Stack } from 'expo-router';

import { AgentsSquadsPage } from '@/components/agents/squads/AgentsSquadsPage';
import { SQUADS_WORDS } from '@axiboard/shared/agents-squads-text';

export default function AgentsSquadsRoute() {
  return (
    <>
      <Stack.Screen options={{ title: SQUADS_WORDS.page }} />
      <AgentsSquadsPage />
    </>
  );
}
