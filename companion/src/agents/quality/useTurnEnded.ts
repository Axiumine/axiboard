// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useRef } from 'react';

import { useConnection } from '@/store/connection';

/** Calls `then` when a turn of the session ends, or the session itself. */
export function useTurnEnded(sessionId: string, then: () => void): void {
  const working = useConnection((s) => {
    const live = s.live[sessionId];
    return !!live && !live.exited && !!live.busy;
  });
  const before = useRef(working);
  useEffect(() => {
    if (before.current && !working) then();
    before.current = working;
  });
}
