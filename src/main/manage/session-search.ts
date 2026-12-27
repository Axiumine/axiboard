// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// search_sessions: the sessions whose title or messages hold some words, as far
// as the session that asks may read (read-scope.ts). What was said is searched
// there; the titles in its whole project, where list_sessions shows them.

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
}

interface SearchArgs {
  query: string;
  project?: string;
  limit: number;
}

/** Where one search looks, and how that is said. */
interface Reach {
  searched: string;
  everywhere?: string[] | null;
  titles?: string[];
  said?: string[];
}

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

  private find(text: string, limit: number, { everywhere, titles = [], said = [] }: Reach): TextHit[] {
    const { findText } = this.deps;
    if (everywhere !== undefined) return findText({ query: text, limit, ...(everywhere && { sessionIds: everywhere }) });
    const inMessages = findText({ query: text, limit, sessionIds: said });
    const seen = new Set(inMessages.map((hit) => hit.id));
    // Only that a title holds the words: what was said there is not for this session.
    const inTitles = findText({ query: text, limit, sessionIds: titles, titleOnly: true })
      .filter((hit) => !seen.has(hit.id))
      .map((hit) => ({ ...hit, text: '' }));
    return [...inMessages, ...inTitles].slice(0, limit);
  }

  search(caller: Caller, { query, project, limit }: SearchArgs) {
    const { reads, refuse } = this.deps;
    const text = query.trim();
    if (text.length < MIN) refuse('"query" must be text of 3 to 200 characters.');
    const reach = this.reachOf(caller, project);
    const sessions = this.find(text, limit, reach).map((hit) => ({ ...reads.describe(hit.id, caller.id), ...(hit.text ? { text: hit.text } : {}) }));
    return { searched: reach.searched, sessions };
  }
}
