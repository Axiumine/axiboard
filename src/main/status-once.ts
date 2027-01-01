// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// status-once.ts — one status at a time for each watched repository, for Git's graph and Mercurial's.

import { present } from '../common/present';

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

/** A slow status is waited for ten times as long: reading takes a tenth of the time at most. */
const SLOWNESS = 10;

/**
 * For a system whose working trees are not watched (Linux: inotify takes a watch for each folder, and a large tree uses
 * up the user's limit): the status of a watched repository is read again on a slow beat, `everyMs` apart and longer
 * where it is slow, never two at once. It ends with the watch, whose stop clears `beatTimer`.
 */
function beatStatus<S extends { beatTimer: NodeJS.Timeout | undefined }>(watches: ReadonlyMap<string, S>, folderPath: string, check: (folderPath: string) => Promise<void>, everyMs: number): void {
  const state = present(watches.get(folderPath), folderPath);
  const wait = (tookMs: number): void => {
    state.beatTimer = setTimeout(
      () => {
        const started = Date.now();
        void check(folderPath).then(() => {
          if (watches.get(folderPath) === state) wait(Date.now() - started);
        });
      },
      Math.max(everyMs, tookMs * SLOWNESS),
    );
    state.beatTimer.unref();
  };
  wait(0);
}

export { statusOnce, beatStatus };
