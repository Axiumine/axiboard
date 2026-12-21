// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Pure launch-state helpers shared by main and unit tests.

/** The open session a launch looks for: what findOpenSession reads of it. */
export interface LaunchSession {
  exited?: boolean;
  realSessionId?: string | null;
  launchedAs?: string | null;
}

export interface StartFreshInput {
  isNew?: boolean;
  isPlainTerminal?: boolean;
  hasCachedSession?: boolean;
  resumeExisting?: boolean;
}

/**
 * Decide whether an open-terminal request should create a new CLI session.
 *
 * A caller may deliberately seed a transcript before the cache indexer has
 * seen it (the schedule creator does this to provide its welcome message).
 * Such a session must be resumed even when there is no cached row yet.
 */
export function shouldStartFresh({ isNew, isPlainTerminal, hasCachedSession, resumeExisting }: StartFreshInput): boolean {
  if (isNew) return true;
  if (isPlainTerminal) return false;
  if (resumeExisting) return false;
  return !hasCachedSession;
}

/** Archived transcript sessions must be restored before they can be resumed. */
export function shouldBlockArchivedSession({ isNew, isPlainTerminal, archived }: { isNew?: boolean; isPlainTerminal?: boolean; archived?: unknown }): boolean {
  return !isNew && !isPlainTerminal && !!archived;
}

/**
 * The open session that a launch under `id` is for, as [key, session], or null:
 * the one that has this id now, as its key or as its real one. Or one that
 * another launch started under it since this one began (it is not in
 * `openBefore`), and that has another id by now.
 */
export function findOpenSession<S extends LaunchSession>(activeSessions: Iterable<[string, S], unknown, unknown>, id: string, openBefore: { has(session: S): boolean }): [string, S] | null {
  const open = [...activeSessions].filter(([, session]) => !session.exited);
  return open.find(([key, session]) => key === id || session.realSessionId === id)
    || open.find(([, session]) => session.launchedAs === id && !openBefore.has(session))
    || null;
}
