// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// search_sessions: the sessions whose title or messages hold some words, as far
// as the session that asks may read (read-scope.ts). What was said is searched
// there; the titles in its whole project, where list_sessions shows them. With
// "agent", only that agent's sessions. A session of an agent may also read what
// was said in the past sessions of its agent in its own project.

import type { Caller, SessionReads } from '../session-control-read';
import type { ScopeRules } from './read-scope';
import type { TextHit, TextQuery } from './session-text-index';

interface SessionSearchDeps {
  reads: SessionReads;
  scope: ScopeRules;
  /** The sessions of the caller's squad, or itself alone. */
  squadOf: (callerId: string) => string[];
  findText: (query: TextQuery) => TextHit[];
  refuse: (message: string) => never;
  agents?: AgentSessions | undefined;
}

/** What a search reads of the agents' sessions (app/agent-tools-wiring.ts). */
interface AgentSessions {
  sessionsOf: (callerId: string, slug: string) => string[];
  pastOf: (callerId: string) => string[];
}

interface SearchArgs {
  query: string;
  project?: string;
  limit: number;
  agent?: string;
}

/** Where one search looks, and how that is said: in these sessions, or in what was said in some and the titles of others. */
type Reach = { searched: string } & ({ everywhere: string[] | null } | { everywhere?: undefined; said: string[]; titles: string[] });

const MIN = 3;

export class SessionSearch {
  private readonly deps: SessionSearchDeps;

  constructor(deps: SessionSearchDeps) {
    this.deps = deps;
  }

  /** null for "every session": the index looks in all of them without a list. */
  private reachOf(caller: Caller, given: string | undefined): Reach {
    const { reads, scope, squadOf } = this.deps;
    const level = scope.level(caller.id);
    if (level === 'all' && given === undefined) return { searched: 'Every project.', everywhere: null };
    const project = reads.projectToRead(caller, given);
    const ids = project ? reads.projectRows(project, true).map((row) => row.sessionId) : [];
    const squad = squadOf(caller.id);
    if (level === 'squad') return { searched: 'What was said in your squad, and the titles of your project.', said: squad, titles: ids };
    return level === 'all' ? { searched: `The project ${project?.name}.`, everywhere: ids } : { searched: 'Your project.', everywhere: [...new Set([...ids, ...squad])] };
  }

  /** With the caller's past sessions as an agent, when it looks in its own project. */
  private withPast(caller: Caller, reach: Reach, given: string | undefined): Reach {
    const { reads, agents } = this.deps;
    if (!agents || (given !== undefined && reads.projectToRead(caller, given)?.id !== reads.projectOfSession(caller.id)?.id)) return reach;
    const past = agents.pastOf(caller.id);
    const widened = (ids: string[]): string[] => [...new Set([...ids, ...past])];
    if (reach.everywhere !== undefined) return { ...reach, everywhere: reach.everywhere && widened(reach.everywhere) };
    return { ...reach, said: widened(reach.said) };
  }

  /** The reach cut to the sessions of one agent. */
  private ofAgent(caller: Caller, reach: Reach, slug: string): Reach {
    const { agents, refuse } = this.deps;
    const theirs = new Set((agents ?? refuse('There are no agents here.')).sessionsOf(caller.id, slug));
    const kept = (ids: string[]): string[] => ids.filter((id) => theirs.has(id));
    const searched = `${reach.searched} Only the sessions of the agent ${slug}.`;
    if (reach.everywhere !== undefined) return { searched, everywhere: reach.everywhere ? kept(reach.everywhere) : [...theirs] };
    return { searched, said: kept(reach.said), titles: kept(reach.titles) };
  }

  private find(text: string, limit: number, reach: Reach): TextHit[] {
    const { findText } = this.deps;
    if (reach.everywhere !== undefined) return findText({ query: text, limit, ...(reach.everywhere && { sessionIds: reach.everywhere }) });
    const { said, titles } = reach;
    const inMessages = findText({ query: text, limit, sessionIds: said });
    const seen = new Set(inMessages.map((hit) => hit.id));
    // Only that a title holds the words: what was said there is not for this session.
    const inTitles = findText({ query: text, limit, sessionIds: titles, titleOnly: true })
      .filter((hit) => !seen.has(hit.id))
      .map((hit) => ({ ...hit, text: '' }));
    return [...inMessages, ...inTitles].slice(0, limit);
  }

  search(caller: Caller, { query, project, limit, agent }: SearchArgs) {
    const { reads, refuse } = this.deps;
    const text = query.trim();
    if (text.length < MIN) refuse('"query" must be text of 3 to 200 characters.');
    const whole = this.withPast(caller, this.reachOf(caller, project), project);
    const reach = agent === undefined ? whole : this.ofAgent(caller, whole, agent);
    const sessions = this.find(text, limit, reach).map((hit) => ({ ...reads.describe(hit.id, caller.id), ...(hit.text ? { text: hit.text } : {}) }));
    return { searched: reach.searched, sessions };
  }
}
