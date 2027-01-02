// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, for the
// Sessions and Projects tabs. Pure functions over the session lists, so the
// rules hold the same in both tabs and can be tested without a window.
import type { SidebarFolder, SidebarSession } from './types';
import { matcherOf, type TextSearch } from '../../../../shared/src/list-search';
import { titleMatches } from '../../../../shared/src/session-overview';
import { projectSearchResults as resultsByProject, type ProjectFound, type SearchProject } from '../../../../shared/src/session-search';
import { textOr } from '../../../common/unknown-values';

/** The titles a row may show, and the name of its agent. */
const titlesOf = ({ name, aiTitle, summary, agentName }: SidebarSession): unknown[] => [name, aiTitle, summary, agentName].filter((text) => typeof text === 'string');

/** Whether the title a session row shows, or the name of its agent, contains the query (shared with the Session Overview). */
export function sessionTitleMatches(session: SidebarSession | null | undefined, query: unknown, options?: TextSearch): boolean {
  return !!session && titleMatches(session, textOr(query), options);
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

/** What is searched for on the Projects tab, and what is left out of it. */
interface ProjectsAsked<P, S> {
  query: unknown;
  options?: TextSearch;
  matchIds: Set<string>;
  excludedProjects?: Set<string>;
  excludedSessions?: Set<string>;
  sessionsOf: (project: P) => S[];
  isRunning: (id: string) => boolean;
}

/** The Projects tab's results, by the rules every app shares (shared/src/session-search). */
export function projectSearchResults<P extends SearchProject, S extends { sessionId: string }>(projects: P[], { query, options, ...asked }: ProjectsAsked<P, S>): ProjectFound<P, S>[] {
  return resultsByProject(projects, { ...asked, matches: matcherOf(query, options) });
}

// What "Stop" ends: shared with the phone app and Axiboard Server.
export { runningAmong } from '../../../../shared/src/session-search';

/** The sessions shown, once each, in order. */
export function uniqueSessions<S extends { sessionId: string }>(sessions: S[]): S[] {
  const seen = new Set<string>();
  return sessions.filter((s) => !seen.has(s.sessionId) && seen.add(s.sessionId));
}
