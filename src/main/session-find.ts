// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// find-sessions: the sessions whose title or messages hold a text with Match case, Match whole word or Use regular
// expression on. The full-text index knows none of the three: it narrows the sessions where it can, and each text is then
// tried as it is. Run in the search worker (workers/search-messages.ts), as it may read every conversation.

import type Database from 'better-sqlite3';
import { textMatcher, type TextSearch } from '../../shared/src/list-search';
import { indexQueryFor } from './message-windows';

interface SessionText {
  id: string;
  title: string;
  body: string;
}

export interface SessionTexts {
  /** The indexed sessions, or those the index finds `lookup` in. */
  rows(lookup: string | null): Iterable<SessionText>;
}

export function sessionTexts(db: Database.Database): SessionTexts {
  const all = db.prepare<[], SessionText>(`
    SELECT search_map.id, search_fts.title, search_fts.body
    FROM search_map CROSS JOIN search_fts ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = 'session'
  `);
  const found = db.prepare<[string], SessionText>(`
    SELECT search_map.id, search_fts.title, search_fts.body
    FROM search_fts CROSS JOIN search_map ON search_map.rowid = search_fts.rowid
    WHERE search_fts MATCH ? AND search_map.type = 'session'
  `);
  return {
    rows: (lookup) => (lookup === null ? all.iterate() : found.iterate(`"${lookup.replace(/"/g, '""')}"`)),
  };
}

/** The ids of the sessions that hold `query`. Throws what is wrong with it as a regular expression. */
export function findSessions(query: string, options: TextSearch, texts: SessionTexts): string[] {
  const { matches, error } = textMatcher(query, options);
  if (error !== null) throw new Error(error);
  // What a regular expression needs is not one text that the index can look up.
  const lookup = options.isRegex ? null : indexQueryFor(query);
  const ids: string[] = [];
  // One row at a time: together the conversations may be larger than the memory there is.
  for (const { id, title, body } of texts.rows(lookup)) if (matches(title) || matches(body)) ids.push(id);
  return ids;
}
