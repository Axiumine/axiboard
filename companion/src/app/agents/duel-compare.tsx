// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { DuelCompareScreen } from '@/components/agents/quality/DuelCompareScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function DuelCompareRoute() {
  const sessionId = idParam(useLocalSearchParams<{ sessionId?: string }>().sessionId);
  return sessionId ? <DuelCompareScreen sessionId={sessionId} /> : <CannotOpen title="Compare the two tries" />;
}
