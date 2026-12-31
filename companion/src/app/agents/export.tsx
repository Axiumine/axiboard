// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { ExportScreen } from '@/components/agents/learn/ExportScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function ExportRoute() {
  const id = idParam(useLocalSearchParams<{ id?: string }>().id);
  return id ? <ExportScreen id={id} /> : <CannotOpen title="Export the agent" />;
}
