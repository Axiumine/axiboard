// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The rows of session_cache, as the statements of db.ts read them.

export interface SessionCacheRow {
  sessionId: string;
  folder: string;
  projectPath: string | null;
  summary: string | null;
  firstPrompt: string | null;
  created: string | null;
  modified: string | null;
  messageCount: number | null;
  slug: string | null;
  aiTitle: string | null;
  fileMtime: string | null;
  runtime: string;
  sessionFile: string | null;
  customTitle: string | null;
  textContent: string | null;
  headHash: string | null;
  indexedBytes: number | null;
  firstTimestamp: string | null;
  lastTimestamp: string | null;
  headTexts: string | null;
  tailTexts: string | null;
}

export type SessionCacheListRow = Pick<SessionCacheRow,
  'sessionId' | 'folder' | 'projectPath' | 'summary' | 'firstPrompt' | 'created' | 'modified' |
  'messageCount' | 'slug' | 'aiTitle' | 'fileMtime' | 'runtime' | 'sessionFile'>;

export type SessionCacheFolderRow = Pick<SessionCacheRow, 'sessionId' | 'fileMtime' | 'indexedBytes'>;

/** A cached session without its whole text, which reaches megabytes: what everything but the indexer reads. */
export type SessionCacheInfoRow = Omit<SessionCacheRow, 'textContent'>;
