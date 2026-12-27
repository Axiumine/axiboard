// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions being restarted (restart-session.ts), which are not over for good when their process ends: the listener of
// the processes (ipc.ts) reads it without the code around it.

const restarting = new Set<string>();

/** Marks the session as being restarted, until the function returned is called. */
export function markRestarting(sessionId: string): () => void {
  restarting.add(sessionId);
  return () => {
    restarting.delete(sessionId);
  };
}

export const isRestarting = (sessionId: string): boolean => restarting.has(sessionId);
