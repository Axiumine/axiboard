// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useLocalSearchParams } from 'expo-router';

import { idParam } from '@/agents/routes';
import { ReviewScreen } from '@/components/agents/quality/ReviewScreen';
import { CannotOpen } from '@/components/agents/NotHereYet';

export default function ReviewRoute() {
  const sessionId = idParam(useLocalSearchParams<{ sessionId?: string }>().sessionId);
  return sessionId ? <ReviewScreen sessionId={sessionId} /> : <CannotOpen title="Review" />;
}
