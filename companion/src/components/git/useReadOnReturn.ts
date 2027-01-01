// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useQueryClient } from '@tanstack/react-query';
import { useIsFocused } from 'expo-router';
import { useEffect, useRef } from 'react';

/**
 * A history stays mounted behind another tab or screen, and not every computer tells of a changed file (one on Linux
 * tells of none): it is read again each time it comes back into view. Its rows stay while it is read.
 * `foldersKey` is its folders, one per line.
 */
export function useReadOnReturn(projectId: string, foldersKey: string, active: boolean): void {
  const client = useQueryClient();
  // Not useFocusEffect: it waits for the router, and a window of its own has none.
  const isShown = useIsFocused() && active;
  // The first run is the mount, which reads by itself.
  const isMount = useRef(true);
  useEffect(() => {
    const wasMount = isMount.current;
    isMount.current = false;
    if (wasMount || !isShown) return;
    // A read already on its way is joined, not started over.
    const again = (queryKey: string[]) => void client.invalidateQueries({ queryKey }, { cancelRefetch: false });
    again(['git-info', projectId]);
    for (const folder of foldersKey.split('\n')) again(['git-graph', projectId, folder]);
  }, [isShown, client, projectId, foldersKey]);
}
