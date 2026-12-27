// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A live session by any id it has had. Moved from main.ts unchanged.

interface OwnedSession {
  exited?: boolean;
  realSessionId?: string | null;
}

export function createOwnedSession<S extends OwnedSession>(activeSessions: ReadonlyMap<string, S>) {
  /** The live session behind an id, also under the real id a fork or plan-accept gave it. */
  return function ownedSession(sessionId: string): S | null {
    let session = activeSessions.get(sessionId);
    if (!session) session = [...activeSessions.values()].find((s) => s.realSessionId === sessionId);
    return session && !session.exited ? session : null;
  };
}
