// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useState } from 'react';

import { useAgentRead } from '@/agents/api';
import { useReadOnArrival } from '@/agents/quality/useReadOnArrival';

/** How often the branch is looked at again while a verdict is shown, to say when it is outdated. */
const LOOK_MS = 20_000;

export function useReviews(sessionId: string) {
  // A session with no verdict costs one read, and no timer.
  const [judged, setJudged] = useState(false);
  const read = useAgentRead('get-agent-reviews', [sessionId], { refetchInterval: judged ? LOOK_MS : undefined });
  useReadOnArrival(read, sessionId);
  const has = !!read.data?.length;
  if (has !== judged) setJudged(has);
  return read;
}
