// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, as the
// desktop's search bar does it (public/search-results.js in axiboard).

import type { Project } from '@/projects/model';
import { projectSessions } from '@/projects/model';
import { PLAIN_SEARCH, textMatcher, type TextMatcher, type TextSearch } from '@axiboard/shared/list-search';
import { sessionState, sessionTitle, type LiveState, type Session } from './model';

/** What tells whether a text holds the query, with the buttons of the field; nothing does when it is no regular expression. */
export const matcherOf = (query: string, options: TextSearch = PLAIN_SEARCH): TextMatcher => textMatcher(query, options).matches ?? (() => false);

/**
 * Whether the title a session row shows, or the name of its agent, contains the query. It catches the
 * sessions the computer's search index has not seen: terminals, and sessions
 * with no transcript yet, which are often the ones still running.
 * `matches` is the query's (matcherOf).
 */
export function titleMatches(session: Pick<Session, 'name' | 'aiTitle' | 'summary' | 'agentName'>, matches: TextMatcher): boolean {
  return [session.name, session.aiTitle, session.summary, session.agentName].some((text) => typeof text === 'string' && matches(text));
}

/** The search's matches: the index's hits, plus every session whose title matches. */
export function matchesWithTitles(hitIds: Iterable<string>, sessions: Session[], matches: TextMatcher): Set<string> {
  const ids = new Set(hitIds);
  for (const session of sessions) if (titleMatches(session, matches)) ids.add(session.sessionId);
  return ids;
}

/** A session with a live process, whatever it is doing. */
export function isLive(live: LiveState | undefined): boolean {
  return sessionState(live) !== 'idle';
}

export type ProjectResult = { project: Project; sessions: Session[] };

/**
 * The Projects tab's results: each project the search found, with the
 * sessions to list under it. Those are the ones that match and, when the
 * project's own name matches, the ones running in it. Projects and sessions
 * left out of this search are gone; a project whose sessions were all left
 * out still shows, as it was found.
 */
export function projectSearchResults(projects: Project[], { matches, matchIds, excludedProjects = new Set(), excludedSessions = new Set(), isRunning }: { matches: TextMatcher; matchIds: Set<string>; excludedProjects?: Set<string>; excludedSessions?: Set<string>; isRunning: (id: string) => boolean }): ProjectResult[] {
  const results: ProjectResult[] = [];
  for (const project of projects) {
    if (excludedProjects.has(project.id)) continue;
    const nameMatched = matches(project.name);
    const all = projectSessions(project);
    if (!nameMatched && !all.some((s) => matchIds.has(s.sessionId))) continue;
    const sessions = all.filter((s) => !excludedSessions.has(s.sessionId) && (matchIds.has(s.sessionId) || (nameMatched && isRunning(s.sessionId))));
    results.push({ project, sessions });
  }
  return results;
}

/** The running sessions among those shown, once each: what "Stop" ends. */
export function runningAmong(sessions: Session[], isRunning: (id: string) => boolean): Session[] {
  const seen = new Set<string>();
  return sessions.filter((s) => {
    if (seen.has(s.sessionId) || !isRunning(s.sessionId)) return false;
    seen.add(s.sessionId);
    return true;
  });
}

/** The one question before Stop: how many, matching what (or `where` they are), and which (mid-turn ones marked). */
export function stopQuestion(running: Session[], busy: Set<string>, query: string, where?: string): { title: string; message: string } {
  const n = running.length;
  const working = running.filter((s) => busy.has(s.sessionId)).length;
  const lines = running.slice(0, 8).map((s) => `${sessionTitle(s)}${busy.has(s.sessionId) ? '  · working' : ''}`);
  if (n > 8) lines.push(`+ ${n - 8} more`);
  const note = working ? `${working} session${working === 1 ? ' is' : 's are'} mid-turn; stopping interrupts work in progress.\n\n` : '';
  return { title: `Stop ${n} running session${n === 1 ? '' : 's'} ${where ?? `matching "${query.trim()}"`}?`, message: note + lines.join('\n') };
}
