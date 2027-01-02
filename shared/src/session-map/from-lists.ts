// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session map shows, from the lists of sessions an app has and what the computer adds to them (get-session-map).
import type { RowState } from '../session-state-word';
import { isClientId } from '../client-id';
import { starterIdOf } from '../session-origin';
import type { SessionOrigin } from '../session-origin';
import type { MapFacts } from './tree';
import type { MapOrigin, MapSession, SessionMapAnswer } from './types';

/** A session of a list, as far as the map reads it. */
interface ListedSession {
  sessionId: string;
  created?: string | null;
  modified?: string | null;
  messageCount?: number;
  runtime?: string | null;
  /** 'terminal' for a shell with no agent in it. */
  type?: string;
  launchedBy?: string | null;
  launchedFrom?: string;
  origin?: SessionOrigin;
  scheduleId?: string | null;
  squadName?: string | null;
  agentId?: string | null;
  agentName?: string | null;
}

/** What an app knows of its sessions. */
interface MapLists<T extends ListedSession> {
  sessions: readonly T[];
  titleOf(session: T): string;
  stateOf(session: T): RowState;
  projectOf(session: T): { id: string; name: string } | null;
  trackOf(session: T): string | null;
  /** The name of a scheduled task; null for one that is gone. */
  scheduleName(id: string): string | null;
  memoryOf(sessionId: string): number | null;
  contextOf(sessionId: string): number | null;
  pullRequestOf(sessionId: string): number | null;
}

const NO_PROJECT = { id: null, name: 'No project' };

/** The session that started this one; null for the user, a schedule and an app outside Axiboard. */
function starterOf({ launchedBy, sessionId }: ListedSession): string | null {
  const id = starterIdOf(launchedBy);
  return id && id !== sessionId && !isClientId(id) ? id : null;
}

/** The sessions that started some of these, or that some of these come from, and are not among them. */
function missingStarters(sessions: readonly ListedSession[], from: SessionMapAnswer['from'] = {}): string[] {
  const listed = new Set(sessions.map(({ sessionId }) => sessionId));
  const starters = sessions.map((session) => starterOf(session) ?? from[session.sessionId]?.sessionId);
  return [...new Set(starters.filter((id): id is string => id !== undefined && !listed.has(id)))];
}

function originOf({ launchedFrom, origin, scheduleId }: ListedSession, scheduleName: MapLists<ListedSession>['scheduleName']): MapOrigin {
  if (launchedFrom) return { kind: 'app', name: launchedFrom };
  if (scheduleId) return { kind: 'schedule', name: scheduleName(scheduleId) ?? 'Scheduled task' };
  return { kind: origin ?? 'user', name: '' };
}

function fromOf(session: ListedSession, { from, titles }: SessionMapAnswer): MapSession['from'] {
  const starter = starterOf(session);
  const link = starter ? { sessionId: starter, link: 'started' as const } : from[session.sessionId];
  if (!link || link.sessionId === session.sessionId) return null;
  return { ...link, title: titles[link.sessionId] };
}

const timeOf = (text: string | null | undefined): number | null => (text && Date.parse(text)) || null;

/** An agent with no id is one this app was not told of: an older computer. */
const agentOf = ({ agentId, agentName }: ListedSession): MapSession['agent'] => (agentName ? { id: agentId ?? null, name: agentName } : null);

const NOTHING: SessionMapAnswer = { questions: [], things: [], from: {}, models: {}, titles: {} };

/** `answer`: null until the computer has answered, and from one that cannot. */
function factsFromLists<T extends ListedSession>(lists: MapLists<T>, answer: SessionMapAnswer | null): MapFacts {
  const { questions, things, ...links } = answer ?? NOTHING;
  const sessions = lists.sessions.map((session): MapSession => ({
    id: session.sessionId,
    title: lists.titleOf(session),
    project: lists.projectOf(session) ?? NO_PROJECT,
    state: lists.stateOf(session),
    track: lists.trackOf(session),
    agent: agentOf(session),
    squad: session.squadName ?? null,
    cli: session.type === 'terminal' ? 'terminal' : (session.runtime ?? 'claude'),
    model: links.models[session.sessionId] ?? null,
    startedAt: timeOf(session.created),
    at: timeOf(session.modified),
    messages: session.messageCount ?? 0,
    context: lists.contextOf(session.sessionId),
    memory: lists.memoryOf(session.sessionId),
    pullRequest: lists.pullRequestOf(session.sessionId),
    from: fromOf(session, { questions, things, ...links }),
    origin: originOf(session, (id) => lists.scheduleName(id)),
  }));
  return { sessions, questions, things };
}

export { factsFromLists, missingStarters };
export type { ListedSession, MapLists };
