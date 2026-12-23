// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef } from 'react';

import { useConnection } from '@/store/connection';

// The sessions on screen. The computer is told of one, which it counts as
// seen; on Android the main window and the sessions' own windows (DeX) are
// one app with one connection, so the one used last is it, and when it closes
// the one before takes its place.

type Place = { sessionId: string };

/** The one used last at the end. */
const places: Place[] = [];

function tell() {
  const next = places.at(-1)?.sessionId ?? null;
  const { viewing, setViewing } = useConnection.getState();
  if (next !== viewing) setViewing(next);
}

function remove(place: Place) {
  const at = places.indexOf(place);
  if (at >= 0) places.splice(at, 1);
}

/** `sessionId` is on this screen while `shown`. Returns what to call when this screen is touched. */
export function useViewing(sessionId: string, shown: boolean): () => void {
  const here = useRef<Place | null>(null);
  useEffect(() => {
    if (!shown) return;
    const place = { sessionId };
    here.current = place;
    places.push(place);
    tell();
    return () => {
      here.current = null;
      remove(place);
      tell();
    };
  }, [sessionId, shown]);
  return useCallback(() => {
    const place = here.current;
    if (!place) return;
    remove(place);
    places.push(place);
    tell();
  }, []);
}
