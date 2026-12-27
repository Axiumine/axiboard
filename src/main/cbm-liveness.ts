// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether a codebase-memory-mcp session that says nothing is hung.
//
// CBM answers one request at a time: while a call runs (the index of a large
// repository can take many seconds) it answers nothing, a ping included, until
// that call ends. So a request that times out proves nothing about the session,
// and a ping cannot tell a busy one from a hung one. A request that times out
// is only rejected. The session counts as hung only when nothing at all has
// come from it for a long time, counted from the oldest request that is still
// unanswered or that was given up, no request with a longer time limit of its
// own is still waiting, and no index job is known to run.

interface Options {
  now: () => number;
  /** How long a session that owes an answer must say nothing before it counts as hung. */
  hungAfterMs: number;
  /** How long an index job stays known to run after the last time the app asked after it. */
  jobGraceMs: number;
}

/** A request the session owes an answer to: `limitMs` is its own time limit while it waits, null once it was given up. */
interface Owed {
  sentAt: number;
  limitMs: number | null;
}

export function createLiveness({ now, hungAfterMs, jobGraceMs }: Options) {
  let heardAt = 0;
  let jobAt = -Infinity;
  // By request id, which is the order they were sent in.
  const owed = new Map<number, Owed>();
  return {
    /** A new session: it owes nothing and has said nothing. */
    reset(): void {
      heardAt = 0;
      jobAt = -Infinity;
      owed.clear();
    },
    /** A line came from the session. */
    heard(): void {
      heardAt = now();
    },
    /** A request went to the session, with its own time limit. */
    sent(id: number, limitMs: number): void {
      owed.set(id, { sentAt: now(), limitMs });
    },
    /** The caller stopped waiting for a request; the session may still answer it. */
    gaveUp(id: number): void {
      const entry = owed.get(id);
      if (entry) entry.limitMs = null;
    },
    /** The answer to request `id` came. A session that answers a later request is past the earlier ones, whether or not it ever answers them. */
    answered(id: number): void {
      for (const key of owed.keys()) if (key <= id) owed.delete(key);
    },
    /** The app is following an index job: the session may be busy with it for long. */
    job(): void {
      jobAt = now();
    },
    /** Whether the session has said nothing for long, while it owes an answer that nothing excuses. */
    hung(): boolean {
      const oldest = owed.values().next().value;
      if (!oldest || now() - jobAt < jobGraceMs) return false;
      for (const { limitMs } of owed.values()) if (limitMs !== null && limitMs > hungAfterMs) return false;
      return now() - Math.max(oldest.sentAt, heardAt) >= hungAfterMs;
    },
  };
}
