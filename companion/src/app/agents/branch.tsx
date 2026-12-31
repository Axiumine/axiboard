// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { BranchScreen } from '@/components/agents/quality/BranchScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function BranchRoute() {
  const sessionId = idParam(useLocalSearchParams<{ sessionId?: string }>().sessionId);
  return sessionId ? <BranchScreen sessionId={sessionId} /> : <CannotOpen title="Branch check" />;
}
