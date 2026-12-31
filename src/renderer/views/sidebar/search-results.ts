// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, for the
// Sessions and Projects tabs. Pure functions over the session lists, so the
// rules hold the same in both tabs and can be tested without a window.
import type { SidebarFolder, SidebarSession } from './types';

/**
 * Whether the title a session row shows, or the name of its agent, contains the query. It catches the
 * sessions the search index has not seen: terminals, and sessions with no
 * transcript yet, which are often the ones still running.
 */
export function sessionTitleMatches(session: SidebarSession | null | undefined, query: unknown): boolean {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  if (!q || !session) return false;
  return [session.name, session.aiTitle, session.summary, session.agentName].some((text) => typeof text === 'string' && text.toLowerCase().includes(q));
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

/** What the Projects tab's search reads of a project. */
export interface SearchProject {
  id: string;
  name?: string | null;
}

/**
 * The Projects tab's results: each project the search found, with the
 * sessions to list under it. Those are the ones that match and, when the
 * project's own name matches, the ones running in it. Projects and sessions
 * left out of this search are gone. A project whose sessions were all left
 * out still shows, as it was found.
 */
export function projectSearchResults<P extends SearchProject, S extends { sessionId: string }>(
  projects: P[],
  {
    query,
    matchIds,
    excludedProjects = new Set<string>(),
    excludedSessions = new Set<string>(),
    sessionsOf,
    isRunning,
  }: {
    query: unknown;
    matchIds: Set<string>;
    excludedProjects?: Set<string>;
    excludedSessions?: Set<string>;
    sessionsOf: (project: P) => S[];
    isRunning: (id: string) => boolean;
  },
): { project: P; sessions: S[] }[] {
  const q = String(query || '')
    .trim()
    .toLowerCase();
  const results: { project: P; sessions: S[] }[] = [];
  for (const project of projects) {
    if (excludedProjects.has(project.id)) continue;
    const nameMatched =
      !!q &&
      String(project.name || '')
        .toLowerCase()
        .includes(q);
    const all = sessionsOf(project);
    if (!nameMatched && !all.some((s) => matchIds.has(s.sessionId))) continue;
    const sessions = all.filter((s) => !excludedSessions.has(s.sessionId) && (matchIds.has(s.sessionId) || (nameMatched && isRunning(s.sessionId))));
    results.push({ project, sessions });
  }
  return results;
}

/** The running sessions among those shown, once each: what "Stop" ends. */
export function runningAmong<S extends { sessionId: string }>(sessions: S[], isRunning: (id: string) => boolean): S[] {
  const seen = new Set<string>();
  return sessions.filter((s) => {
    if (seen.has(s.sessionId) || !isRunning(s.sessionId)) return false;
    seen.add(s.sessionId);
    return true;
  });
}

/** The sessions shown, once each, in order. */
export function uniqueSessions<S extends { sessionId: string }>(sessions: S[]): S[] {
  const seen = new Set<string>();
  return sessions.filter((s) => !seen.has(s.sessionId) && seen.add(s.sessionId));
}
