// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What "Search in messages" with First or Last reads of the database (message-windows.ts searchMessageWindows), on the
// connection it is given: the main process's (db.ts) or the read-only one of the search worker (workers/search-messages.ts).

import type Database from 'better-sqlite3';
import { fieldsOf, messageOf } from '../common/unknown-values';
import type { MessageWindowDb, MessageWindowRow } from './message-windows';

// The errors SQLite gives a MATCH it cannot parse, not one that says the index could not be read.
function isRefusedFtsQuery(err: unknown): boolean {
  const { code, message } = fieldsOf(err);
  return code === 'SQLITE_ERROR' && /unterminated string|^fts5: /i.test(String(message));
}

export function messageWindowDb(db: Database.Database): MessageWindowDb {
  // Every cached session whose messages hold a text, without the 50-row limit of searchQuery: the same sessions First and
  // Last look at. CROSS JOIN keeps the index lookup outermost, run once rather than once per cached session.
  const bodyIds = db.prepare<[string], { id: string }>(`
    SELECT DISTINCT search_map.id
    FROM search_fts
    CROSS JOIN search_map ON search_map.rowid = search_fts.rowid
    WHERE search_fts MATCH ? AND search_map.type = 'session'
      AND search_map.id IN (SELECT sessionId FROM session_cache)
  `);
  // Every row, or the rows asked for.
  const allWindows = db.prepare<[], MessageWindowRow>('SELECT sessionId, headTexts, tailTexts FROM session_cache');
  const windowsOf = db.prepare<[string], MessageWindowRow>(`
    SELECT sessionId, headTexts, tailTexts FROM session_cache
    WHERE sessionId IN (SELECT value FROM json_each(?))
  `);
  // Cached sessions with no search document, which the index cannot find.
  const unindexed = db.prepare<[], { sessionId: string }>(`
    SELECT sessionId FROM session_cache
    WHERE sessionId NOT IN (SELECT id FROM search_map WHERE type = 'session')
  `);

  return {
    /**
     * The cached sessions whose messages hold `query` as it is (not their title). Under 3 characters the trigram index finds
     * nothing: []. null when the index could not answer, so that a caller does not read it as "no session".
     */
    matchSessionBodyIds(query: unknown): string[] | null {
      const text = typeof query === 'string' ? query.trim() : '';
      if (text.length < 3) return [];
      try {
        return bodyIds.all('body:"' + text.replace(/"/g, '""') + '"').map((row) => row.id);
      } catch (err) {
        if (!isRefusedFtsQuery(err)) console.warn('[search] The message index could not be read:', messageOf(err));
        return null;
      }
    },
    /** { sessionId, headTexts, tailTexts } of every cached session, or of those in `sessionIds`. */
    getMessageWindows(sessionIds: string[] | null = null): MessageWindowRow[] {
      if (sessionIds === null) return allWindows.all();
      return sessionIds.length ? windowsOf.all(JSON.stringify(sessionIds)) : [];
    },
    /** The cached sessions that have no search document. */
    getUnindexedSessionIds(): string[] {
      return unindexed.all().map((row) => row.sessionId);
    },
  };
}
