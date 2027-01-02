// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is kept of each session (db.ts): its name, pin and archive, and the cache of its transcript.

import type Database from 'better-sqlite3';
import * as starTints from '../../shared/src/star-tints';
import type { SessionCacheFolderRow, SessionCacheInfoRow, SessionCacheListRow, SessionCacheRow } from './db-session-rows';
import type { Statements } from './db-statements';
import type { CacheMetaRow, CachedSessionInput, SessionMetaRow, SlugSessionRow } from './db-types';

export function metaStore(db: Database.Database, stmts: Statements) {
  function getMeta(sessionId: string): SessionMetaRow | null {
    return stmts.get.get(sessionId) || null;
  }

  function getAllMeta(): Map<string, SessionMetaRow> {
    const rows = stmts.getAll.all();
    const map = new Map<string, SessionMetaRow>();
    for (const row of rows) map.set(row.sessionId, row);
    return map;
  }

  function setName(sessionId: string, name: string | null): void {
    stmts.upsertName.run(sessionId, name);
  }

  /** Pin or unpin a session. A pin gets a tint the other pinned sessions use least. */
  function toggleStar(sessionId: string): { starred: number | null; starTint: number | null } {
    const used = stmts.starTints.all(sessionId).map((r) => r.starTint);
    stmts.upsertStar.run({ sessionId, tint: starTints.pickStarTint(used) });
    const row = stmts.get.get(sessionId);
    return { starred: Number(row?.starred), starTint: row?.starTint ?? null };
  }

  /** The pinned sessions in the order given, the first one 0. Sessions not pinned are left alone. */
  const setPinnedOrder = db.transaction((sessionIds: string[]) => {
    let changed = 0;
    sessionIds.forEach((sessionId, rank) => {
      changed += stmts.setPinRank.run(rank, sessionId).changes;
    });
    return changed;
  });

  function setArchived(sessionId: string, archived: unknown): void {
    stmts.upsertArchived.run(sessionId, archived ? 1 : 0);
  }

  return { getMeta, getAllMeta, setName, toggleStar, setPinnedOrder, setArchived };
}

export function cacheReads(stmts: Statements) {
  function isCachePopulated(): boolean {
    return stmts.cacheCount.all().some((row) => row.cnt > 0);
  }

  function getAllCached(): SessionCacheListRow[] {
    return stmts.cacheGetAll.all();
  }

  function getCachedByFolder(folder: string): SessionCacheFolderRow[] {
    return stmts.cacheGetByFolder.all(folder);
  }

  /** Whether a session ran in this folder, in a project or not. */
  const hasSessionsIn = (projectPath: string): boolean => stmts.cacheGetOneIn.get(projectPath) !== undefined;

  /** { slug, sessionId, projectPath, created, modified, projectId, archived } for every session with a slug. */
  function getSlugSessions(): Array<Omit<SlugSessionRow, 'archived'> & { archived: boolean }> {
    return stmts.cacheGetSlugSessions.all().map((r) => ({ ...r, archived: !!r.archived }));
  }

  /** The whole row, its text too: for the indexer, which adds to it. */
  function getCachedSession(sessionId: string): SessionCacheRow | null {
    return stmts.cacheGetSession.get(sessionId) || null;
  }

  /** The row without the session's text: for everything else. */
  function getCachedSessionInfo(sessionId: string): SessionCacheInfoRow | null {
    return stmts.cacheGetSessionInfo.get(sessionId) || null;
  }

  function updateCachedAiTitle(sessionId: string, aiTitle: string | null, runtime: string): number {
    return stmts.cacheUpdateAiTitle.run(aiTitle, sessionId, runtime).changes;
  }

  return { isCachePopulated, getAllCached, getCachedByFolder, hasSessionsIn, getSlugSessions, getCachedSession, getCachedSessionInfo, updateCachedAiTitle };
}

/** A value that is left out of a row, or empty, is stored as null. */
const orNull = <T>(value: T): NonNullable<T> | null => value || null;

function upsertStatementValues(s: CachedSessionInput) {
  return [
    s.sessionId,
    s.folder,
    s.projectPath,
    s.summary,
    s.firstPrompt,
    s.created,
    s.modified,
    s.messageCount || 0,
    orNull(s.slug),
    orNull(s.aiTitle),
    orNull(s.fileMtime),
    s.runtime || 'claude',
    orNull(s.sessionFile),
    orNull(s.customTitle),
    orNull(s.textContent),
    orNull(s.headHash),
    s.indexedBytes || 0,
    orNull(s.firstTimestamp),
    orNull(s.lastTimestamp),
    orNull(s.headTexts),
    orNull(s.tailTexts),
  ];
}

export function cacheWrites(db: Database.Database, stmts: Statements) {
  const upsertCachedSessionsBatch = db.transaction((sessions: CachedSessionInput[]) => {
    for (const s of sessions) stmts.cacheUpsert.run(...upsertStatementValues(s));
  });

  function upsertCachedSessions(sessions: CachedSessionInput[]): void {
    upsertCachedSessionsBatch(sessions);
  }

  function deleteCachedSession(sessionId: string): void {
    stmts.cacheDeleteSession.run(sessionId);
  }

  function deleteCachedFolder(folder: string): void {
    stmts.cacheDeleteFolder.run(folder);
    stmts.metaDelete.run(folder);
  }

  return { upsertCachedSessions, deleteCachedSession, deleteCachedFolder };
}

export function folderMetaStore(stmts: Statements) {
  function getFolderMeta(folder: string): CacheMetaRow | null {
    return stmts.metaGet.get(folder) || null;
  }

  function getAllFolderMeta(): Map<string, CacheMetaRow> {
    const rows = stmts.metaGetAll.all();
    const map = new Map<string, CacheMetaRow>();
    for (const row of rows) map.set(row.folder, row);
    return map;
  }

  function setFolderMeta(folder: string, projectPath: string | null, indexMtimeMs: number | null): void {
    stmts.metaUpsert.run(folder, projectPath, indexMtimeMs);
  }

  return { getFolderMeta, getAllFolderMeta, setFolderMeta };
}
