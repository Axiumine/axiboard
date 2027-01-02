// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A count that grows each time the sessions' states change (updateProjectStatusDots): what shows them draws again.
import { useSyncExternalStore } from 'react';

let statusVersion = 0;
const statusListeners = new Set<() => void>();
const subscribeStatus = (listener: () => void): (() => void) => {
  statusListeners.add(listener);
  return () => {
    statusListeners.delete(listener);
  };
};

/** The sessions' states changed: the rows of the React trees draw them again. */
export function bumpSessionRowStatus(): void {
  statusVersion++;
  for (const listener of [...statusListeners]) listener();
}

/** For a component that shows what the sessions are doing: it draws again each time bumpSessionRowStatus runs. */
export function useSessionStatusVersion(): number {
  return useSyncExternalStore(subscribeStatus, () => statusVersion);
}
