// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cancel-running.ts — stop the action under way in a repository, for Git's graph and Mercurial's.

interface Running {
  actionId?: string;
  cancelled: boolean;
  controller: AbortController;
}

/** Abort the action running in `dir`; with an id, only that one. */
function cancelRunning(inFlight: ReadonlyMap<string, Running>, dir: string, actionId?: string): { ok: true; cancelled: boolean } {
  const running = inFlight.get(dir);
  if (!running || (actionId && running.actionId !== actionId)) return { ok: true, cancelled: false };
  running.cancelled = true;
  running.controller.abort();
  return { ok: true, cancelled: true };
}

export { cancelRunning };
