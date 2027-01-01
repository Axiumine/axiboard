// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueryClient, type QueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useEffectEvent, useRef } from 'react';

import { useScreenShown } from '@/layout/shown';
import { onFront } from '@/notifications/front';

/** Calls `read` each time the app comes back to the front: what it showed may be old, and not every computer tells. */
export function useOnFront(read: () => void): void {
  const latest = useEffectEvent(read);
  useEffect(
    () =>
      onFront((front) => {
        if (front) latest();
      }),
    [],
  );
}

/** Reads a history again, and keeps its rows while it does. A read already on its way is joined, not started over. */
function readHistory(client: QueryClient, projectId: string, foldersKey: string): void {
  const again = (queryKey: string[]) => void client.invalidateQueries({ queryKey }, { cancelRefetch: false });
  again(['git-info', projectId]);
  for (const folder of foldersKey.split('\n')) again(['git-graph', projectId, folder]);
}

/**
 * A history stays mounted behind another tab or screen, and not every computer tells of a changed file (one on Linux
 * tells of none): it is read again each time it comes back into view, and while in view each time the app comes back
 * to the front. `foldersKey` is its folders, one per line.
 */
export function useReadOnReturn(projectId: string, foldersKey: string, active: boolean): void {
  const client = useQueryClient();
  // In view: the screen has the focus, and the tab around shows it.
  const isShown = useIsFocused() && active;
  // On screen: a Surface Duo shows the screen on the left too, without the focus.
  const isInSight = useScreenShown() && active;
  // The first run is the mount, which reads by itself.
  const isMount = useRef(true);
  useEffect(() => {
    const wasMount = isMount.current;
    isMount.current = false;
    if (wasMount || !isShown) return;
    readHistory(client, projectId, foldersKey);
  }, [isShown, client, projectId, foldersKey]);
  useOnFront(() => {
    if (isInSight) readHistory(client, projectId, foldersKey);
  });
}
