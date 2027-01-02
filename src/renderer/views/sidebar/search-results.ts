// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, for the
// Sessions and Projects tabs. Pure functions over the session lists, so the
// rules hold the same in both tabs and can be tested without a window.
import type { SidebarFolder, SidebarSession } from './types';
import { PLAIN_SEARCH, textMatcher, type TextSearch } from '../../../../shared/src/list-search';
import { textOr } from '../../../common/unknown-values';

/** What tells whether a text holds the query, with the buttons of the field; nothing does when it is no regular expression. */
function matcherOf(query: unknown, options: TextSearch = PLAIN_SEARCH): (text: unknown) => boolean {
  return textMatcher(textOr(query), options).matches ?? (() => false);
}

/** The titles a row may show, and the name of its agent. */
const titlesOf = ({ name, aiTitle, summary, agentName }: SidebarSession): unknown[] => [name, aiTitle, summary, agentName].filter((text) => typeof text === 'string');

/**
 * Whether the title a session row shows, or the name of its agent, contains the query. It catches the
 * sessions the search index has not seen: terminals, and sessions with no
 * transcript yet, which are often the ones still running.
 */
export function sessionTitleMatches(session: SidebarSession | null | undefined, query: unknown, options?: TextSearch): boolean {
  return !!session && titlesOf(session).some(matcherOf(query, options));
}

/** The search's matches: the index's hits, plus every session whose title matches. */
export function searchMatchesWithTitles(hitIds: Iterable<string, unknown, unknown>, folders: { sessions?: SidebarSession[] }[] | null | undefined, query: unknown, options?: TextSearch): Set<string> {
  const ids = new Set(hitIds);
  const matches = matcherOf(query, options);
  for (const session of (folders ?? []).flatMap((folder) => folder.sessions ?? [])) {
    if (titlesOf(session).some(matches)) ids.add(session.sessionId);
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
    options,
    matchIds,
    excludedProjects = new Set<string>(),
    excludedSessions = new Set<string>(),
    sessionsOf,
    isRunning,
  }: {
    query: unknown;
    options?: TextSearch;
    matchIds: Set<string>;
    excludedProjects?: Set<string>;
    excludedSessions?: Set<string>;
    sessionsOf: (project: P) => S[];
    isRunning: (id: string) => boolean;
  },
): { project: P; sessions: S[] }[] {
  const named = matcherOf(query, options);
  const results: { project: P; sessions: S[] }[] = [];
  for (const project of projects) {
    if (excludedProjects.has(project.id)) continue;
    const nameMatched = named(textOr(project.name));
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
