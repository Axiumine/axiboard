// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The full-text search of the database (db.ts), and its settings.

import type Database from 'better-sqlite3';
import { messageWindowDb } from './message-window-db';
import type { Statements } from './db-statements';
import type { SearchEntryInput, SearchHitRow } from './db-types';

/** How a search is narrowed: at most `limit` hits, in the titles alone, among `sessionIds` alone. */
export interface SearchOptions {
  limit?: number;
  titleOnly?: boolean;
  sessionIds?: string[] | null;
}

function upsertSearchEntry(stmts: Statements, e: SearchEntryInput): void {
  const folder = e.folder || null;
  const title = e.title || '';
  const body = e.body || '';
  const existing = stmts.searchMapLookup.get(e.id, e.type);
  // Transcript mtime also changes for tool output and CLI bookkeeping. Keep
  // the FTS row when its searchable content is identical, including across
  // app restarts. Comparing the stored text needs no migration or rebuild.
  if (existing && existing.folder === folder && stmts.searchContentMatches.get(existing.rowid, title, body)) return;

  // Delete any existing FTS row for this (id, type) pair before inserting.
  // search_map uses INSERT OR REPLACE which deletes the old row and creates
  // a new one with a new rowid, but the orphaned FTS5 row keyed to the old
  // rowid would never be cleaned up — causing duplicate search results and
  // unbounded FTS table growth.
  if (existing) {
    stmts.searchDeleteByRowid.run(existing.rowid);
    stmts.searchMapDeleteByRowid.run(existing.rowid);
  }
  const result = stmts.searchInsertMap.run(e.id, e.type, folder);
  stmts.searchInsertFts.run(result.lastInsertRowid, title, body);
}

export function searchWrites(db: Database.Database, stmts: Statements) {
  const upsertSearchEntriesBatch = db.transaction((entries: SearchEntryInput[]) => {
    for (const e of entries) upsertSearchEntry(stmts, e);
  });

  function deleteSearchSession(sessionId: string): void {
    stmts.searchDeleteBySession.run(sessionId);
    stmts.searchMapDeleteBySession.run(sessionId);
  }

  function deleteSearchFolder(folder: string): void {
    stmts.searchDeleteByFolder.run(folder);
    stmts.searchMapDeleteByFolder.run(folder);
  }

  function deleteSearchType(type: string): void {
    stmts.searchDeleteByType.run(type);
    stmts.searchMapDeleteByType.run(type);
  }

  function upsertSearchEntries(entries: SearchEntryInput[]): void {
    // Immediate: it reads before it writes, and both the main process and the indexing worker come here.
    upsertSearchEntriesBatch.immediate(entries);
  }

  function updateSearchTitle(id: string, type: string, title: string): void {
    try {
      stmts.searchUpdateTitle.run(title, id, type);
    } catch {
      /* a title that cannot be indexed is left as it was */
    }
  }

  return { upsertSearchEntries, deleteSearchSession, deleteSearchFolder, deleteSearchType, updateSearchTitle };
}

export function searchReads(db: Database.Database, stmts: Statements) {
  function searchByType(type: string, query: string, { limit = 50, titleOnly = false, sessionIds = null }: SearchOptions = {}): SearchHitRow[] {
    try {
      // Wrap in double quotes for exact substring matching with trigram tokenizer.
      // This prevents FTS5 from splitting on punctuation (e.g. "spec.md" → "spec" + "md")
      const escaped = '"' + query.replace(/"/g, '""') + '"';
      // FTS5 column filter: prefix with "title:" to restrict match to title column
      const match = titleOnly ? 'title:' + escaped : escaped;
      const scope = sessionIds === null ? null : JSON.stringify(sessionIds);
      return stmts.searchQuery.all(type, match, scope, scope, limit);
    } catch {
      return [];
    }
  }

  function searchSessionIds(query: string, sessionIds: string[]): string[] {
    if (!query.trim() || !sessionIds.length) return [];
    const match = '"' + query.replace(/"/g, '""') + '"';
    return stmts.searchSessionIds.all(JSON.stringify(sessionIds), match).map((row) => row.id);
  }

  // What "Search in messages" reads, on this connection (message-window-db.ts).
  const { matchSessionBodyIds, getMessageWindows, getUnindexedSessionIds } = messageWindowDb(db);

  /** matchSessionBodyIds, where a query the index refuses finds nothing. */
  function searchSessionBodyIds(query: unknown): string[] {
    return matchSessionBodyIds(query) || [];
  }

  function isSearchIndexPopulated(): boolean {
    return db
      .prepare<[string], { cnt: number }>('SELECT COUNT(*) as cnt FROM search_map WHERE type = ?')
      .all('session')
      .some((row) => row.cnt > 0);
  }

  return { searchByType, searchSessionIds, searchSessionBodyIds, matchSessionBodyIds, getMessageWindows, getUnindexedSessionIds, isSearchIndexPopulated };
}

export function settingsStore(stmts: Statements) {
  function getSetting(key: string): unknown {
    const row = stmts.settingsGet.get(key);
    if (!row) return null;
    try {
      return JSON.parse(row.value);
    } catch {
      return row.value;
    }
  }

  function setSetting(key: string, value: unknown): void {
    stmts.settingsUpsert.run(key, JSON.stringify(value));
  }

  function deleteSetting(key: string): void {
    stmts.settingsDelete.run(key);
  }

  return { getSetting, setSetting, deleteSetting };
}
