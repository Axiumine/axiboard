// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a session search shows, and what its "Stop" button ends, as the
// desktop's search bar does it (public/search-results.js in axiboard).

import { matcherOf, type TextMatcher } from '@axiboard/shared/list-search';
import { runningAmong, projectSearchResults as resultsByProject, type ProjectFound } from '@axiboard/shared/session-search';
import type { Project } from '@/projects/model';
import { projectSessions } from '@/projects/model';
import { sessionState, sessionTitle, type LiveState, type Session } from './model';

export { matcherOf, runningAmong };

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

export type ProjectResult = ProjectFound<Project, Session>;

type ProjectsAsked = { matches: TextMatcher; matchIds: Set<string>; excludedProjects?: Set<string>; excludedSessions?: Set<string>; isRunning: (id: string) => boolean };

/** The Projects tab's results, by the rules every app shares. */
export function projectSearchResults(projects: Project[], asked: ProjectsAsked): ProjectResult[] {
  return resultsByProject(projects, { ...asked, sessionsOf: projectSessions });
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
