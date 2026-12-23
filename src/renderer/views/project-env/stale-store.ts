// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What StaleSessions.tsx remembers, apart so that the listener of ended
// processes (app/shell/ipc.ts) can read it without the views around it: the
// sessions that still have the environment of before a saved local.sh, and the
// ones being restarted, which are not over for good when their process ends.

/** By project. */
const stale = new Map<string, Set<string>>();
const restarting = new Set<string>();
const listeners = new Set<() => void>();
let version = 0;

function changed(): void {
  version += 1;
  for (const listener of listeners) listener();
}

export function subscribeStale(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

export const staleVersion = (): number => version;

export const staleIds = (projectId: string): string[] => [...stale.get(projectId) ?? []];

export function addStale(projectId: string, ids: ReadonlySet<string> | readonly string[]): void {
  stale.set(projectId, new Set([...staleIds(projectId), ...ids]));
  changed();
}

/** The process ended: whatever starts the session again reads the new files. */
export function forgetStale(sessionId: string): void {
  let found = false;
  for (const ids of stale.values()) found = ids.delete(sessionId) || found;
  if (found) changed();
}

/** Marks the session as being restarted, until the function returned is called. */
export function markRestarting(sessionId: string): () => void {
  restarting.add(sessionId);
  return () => { restarting.delete(sessionId); };
}

export const isRestarting = (sessionId: string): boolean => restarting.has(sessionId);

export function resetStaleSessions(): void {
  stale.clear();
  changed();
}
