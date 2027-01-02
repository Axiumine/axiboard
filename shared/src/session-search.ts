// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a search of the sessions shows by project, and what its "Stop" button ends. The desktop's lists, the phone app and
// Axiboard Server are built on it.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

import type { TextMatcher } from './list-search';

/** What the search reads of a project. */
type SearchProject = { id: string; name?: string | null };

type SearchAsked<P, S> = {
  /** Whether a name holds what is searched for, with the buttons of the field (matcherOf). */
  matches: TextMatcher;
  /** The sessions the search found. */
  matchIds: ReadonlySet<string>;
  excludedProjects?: ReadonlySet<string>;
  excludedSessions?: ReadonlySet<string>;
  sessionsOf: (project: P) => readonly S[];
  isRunning: (id: string) => boolean;
};

type ProjectFound<P, S> = { project: P; sessions: S[] };

/**
 * The results by project: each project the search found, with the sessions to list under it. Those are the ones that
 * match and, when the project's own name matches, the ones running in it. Projects and sessions left out of this search
 * are gone. A project whose sessions were all left out still shows, as it was found.
 */
function projectSearchResults<P extends SearchProject, S extends { sessionId: string }>(projects: readonly P[], asked: SearchAsked<P, S>): ProjectFound<P, S>[] {
  const { matches, matchIds, excludedProjects, excludedSessions, sessionsOf, isRunning } = asked;
  const results: ProjectFound<P, S>[] = [];
  for (const project of projects) {
    if (excludedProjects?.has(project.id)) continue;
    const nameMatched = matches(project.name || '');
    const all = sessionsOf(project);
    if (!nameMatched && !all.some((s) => matchIds.has(s.sessionId))) continue;
    const sessions = all.filter((s) => !excludedSessions?.has(s.sessionId) && (matchIds.has(s.sessionId) || (nameMatched && isRunning(s.sessionId))));
    results.push({ project, sessions });
  }
  return results;
}

/** The running sessions among those shown, once each: what "Stop" ends. */
function runningAmong<S extends { sessionId: string }>(sessions: readonly S[], isRunning: (id: string) => boolean): S[] {
  const seen = new Set<string>();
  return sessions.filter((s) => {
    if (seen.has(s.sessionId) || !isRunning(s.sessionId)) return false;
    seen.add(s.sessionId);
    return true;
  });
}

export { projectSearchResults, runningAmong };
export type { SearchProject, ProjectFound };
