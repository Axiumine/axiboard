// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, for the
// Sessions and Projects tabs. Pure functions over the session lists, so the
// rules hold the same in both tabs and can be tested without a window.
import type { SidebarFolder, SidebarSession } from './types';
import { textOr } from '../../../common/unknown-values';
import { titleMatches } from '../../../../shared/src/session-overview';
import { projectSearchResults, runningAmong } from '../../../../shared/src/session-search';

/** Whether the title a session row shows, or the name of its agent, contains the query (shared with the Session Overview). */
export function sessionTitleMatches(session: SidebarSession | null | undefined, query: unknown): boolean {
  return !!session && titleMatches(session, textOr(query));
}

/** The search's matches: the index's hits, plus every session whose title matches. */
export function searchMatchesWithTitles(hitIds: Iterable<string, unknown, unknown>, folders: { sessions?: SidebarSession[] }[] | null | undefined, query: unknown): Set<string> {
  const ids = new Set(hitIds);
  for (const folder of folders || []) {
    for (const session of folder.sessions || []) {
      if (sessionTitleMatches(session, query)) ids.add(session.sessionId);
    }
  }
  return ids;
}

/**
 * The Sessions tab's folders for a search: each with only its matching
 * sessions, minus those left out of this search. A folder whose name matched
 * stays with no sessions; any other folder left with none goes.
 */
export function filterFoldersForSearch<F extends SidebarFolder>(folders: F[], { matchIds, projectPaths = null, excluded = new Set<string>() }: { matchIds: Set<string>; projectPaths?: Set<string> | null; excluded?: Set<string> }): F[] {
  const out: F[] = [];
  for (const folder of folders) {
    const sessions = folder.sessions.filter((s) => matchIds.has(s.sessionId) && !excluded.has(s.sessionId));
    const projectMatched = !!projectPaths && projectPaths.has(folder.projectPath);
    if (!sessions.length && !projectMatched) continue;
    out.push({ ...folder, sessions, _projectMatchedOnly: projectMatched && !sessions.length });
  }
  return out;
}

// The Projects tab's results and what "Stop" ends: shared with the phone app and Axiboard Server.
export { projectSearchResults, runningAmong };

/** The sessions shown, once each, in order. */
export function uniqueSessions<S extends { sessionId: string }>(sessions: S[]): S[] {
  const seen = new Set<string>();
  return sessions.filter((s) => !seen.has(s.sessionId) && seen.add(s.sessionId));
}
