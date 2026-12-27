// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// status-once.ts — one status at a time for each watched repository, for Git's graph and Mercurial's.

interface StatusFlags {
  statusRunning: boolean;
  statusAsked: number;
}

/**
 * Read the status of a watched repository. On a slow one the events that come while it runs ask for one more
 * after it, not for one each. A repository that is no longer watched is left alone.
 */
async function statusOnce<S extends StatusFlags>(watches: ReadonlyMap<string, S>, folderPath: string, read: (folderPath: string, state: S) => Promise<void>): Promise<void> {
  const state = watches.get(folderPath);
  if (!state) return;
  if (state.statusRunning) {
    state.statusAsked += 1;
    return;
  }
  state.statusRunning = true;
  try {
    let asked: number;
    do {
      asked = state.statusAsked;
      await read(folderPath, state);
    } while (state.statusAsked !== asked && watches.get(folderPath) === state);
  } finally {
    state.statusRunning = false;
  }
}

export { statusOnce };
