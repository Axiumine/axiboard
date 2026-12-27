// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the session cache (session-cache.ts) writes of what was read: a folder's sessions and their search
// documents, the titles kept outside transcripts, and the hidden projects that a new session brings back.

import fs from 'fs';
import { cache, globalSettings, harnesses } from './session-cache-state';
import type { CachedRow, FolderPlan, GlobalSettings, SearchEntry, SessionRow, TitleSource } from './session-cache-state';

/** The hidden projects' times, as a map of their own. */
function timestampsOf(global: GlobalSettings): Record<string, unknown> {
  const saved = global.hiddenProjectTimestamps;
  return saved && typeof saved === 'object' && !Array.isArray(saved) ? { ...saved } : {};
}

/** Gives a time to each hidden project that has none. */
function stampHidden(hidden: string[], timestamps: Record<string, unknown>, now: number): boolean {
  let changed = false;
  for (const projectPath of hidden) {
    if (!Number.isFinite(Number(timestamps[projectPath]))) {
      timestamps[projectPath] = now;
      changed = true;
    }
  }
  return changed;
}

/** Drops the times of the projects that are not hidden any more. */
function dropShown(hidden: string[], timestamps: Record<string, unknown>): boolean {
  let changed = false;
  for (const projectPath of Object.keys(timestamps)) {
    if (!hidden.includes(projectPath)) {
      Reflect.deleteProperty(timestamps, projectPath);
      changed = true;
    }
  }
  return changed;
}

/**
 * Give hidden projects from older builds a baseline time. Without one, the
 * first ordinary rescan after upgrading could mistake an old transcript for a
 * newly-created session and immediately undo the user's hide choice.
 */
export function initializeHiddenProjectTimestamps(now: number = Date.now()): void {
  const global = globalSettings();
  const hidden = Array.isArray(global.hiddenProjects) ? global.hiddenProjects : [];
  const timestamps = timestampsOf(global);
  const stamped = stampHidden(hidden, timestamps, now);
  const dropped = dropShown(hidden, timestamps);

  if (stamped || dropped) {
    global.hiddenProjectTimestamps = timestamps;
    cache.db.setSetting('global', global);
  }
}

/** When a session was made, as its file and its transcript tell; NaN when neither does. */
function createdAtOf(session: SessionRow): number {
  const creationTimes: number[] = [];
  if (session.sessionFile) {
    try {
      const birthtimeMs = fs.statSync(session.sessionFile).birthtimeMs;
      if (Number.isFinite(birthtimeMs) && birthtimeMs > 0) creationTimes.push(birthtimeMs);
    } catch {
      /* The file is gone: the transcript's own time is left. */
    }
  }
  const transcriptCreatedAt = Date.parse(session.created);
  if (Number.isFinite(transcriptCreatedAt)) creationTimes.push(transcriptCreatedAt);
  return creationTimes.length ? Math.max(...creationTimes) : NaN;
}

/** The hidden projects that got a session made after they were hidden. */
function restoredBy(sessions: SessionRow[], hidden: Set<string>, timestamps: Record<string, unknown>): Set<string> {
  const restored = new Set<string>();
  for (const session of sessions) {
    if (session.projectPath === undefined || !hidden.has(session.projectPath)) continue;
    const hiddenAt = Number(timestamps[session.projectPath]);
    if (!Number.isFinite(hiddenAt)) continue;

    const createdAt = createdAtOf(session);
    if (Number.isFinite(createdAt) && createdAt >= hiddenAt) {
      restored.add(session.projectPath);
    }
  }
  return restored;
}

function restoreProjectsWithNewSessionsImpl(sessions: SessionRow[]): string[] {
  if (!sessions.length) return [];

  const global = globalSettings();
  const hidden = new Set(global.hiddenProjects || []);
  if (!hidden.size) return [];
  const timestamps = global.hiddenProjectTimestamps || {};
  const restored = restoredBy(sessions, hidden, timestamps);

  if (!restored.size) return [];
  global.hiddenProjects = [...hidden].filter((projectPath) => !restored.has(projectPath));
  const nextTimestamps = { ...timestamps };
  for (const projectPath of restored) Reflect.deleteProperty(nextTimestamps, projectPath);
  global.hiddenProjectTimestamps = nextTimestamps;
  cache.db.setSetting('global', global);
  for (const projectPath of restored) cache.log.info(`[projects] restored hidden project after new session: ${projectPath}`);
  return [...restored];
}

/**
 * Restore a hidden project when indexing finds a transcript file created after
 * the project was hidden. File birth time distinguishes a new session from an
 * old hidden session merely receiving more output; transcript `created` is a
 * second signal for filesystems with coarse or unavailable birth times.
 */
export function restoreProjectsWithNewSessions(sessions: SessionRow[]): string[] {
  const { withImmediateTransaction } = cache.db;
  if (withImmediateTransaction) {
    const hidden = new Set<string | undefined>(globalSettings().hiddenProjects || []);
    if (!sessions.some((s) => hidden.has(s.projectPath))) return [];
    return withImmediateTransaction(() => restoreProjectsWithNewSessionsImpl(sessions));
  }
  return restoreProjectsWithNewSessionsImpl(sessions);
}

/** The search document of a session. Its title follows the sidebar's: user rename > custom-title > ai-title. */
export function searchEntryOf(s: SessionRow): SearchEntry {
  const name = cache.db.getMeta(s.sessionId)?.name || s.customTitle || s.aiTitle || '';
  return { id: s.sessionId, type: 'session', folder: s.folder, title: (name ? name + ' ' : '') + s.summary, body: s.textContent };
}

function applyFolderRefreshImpl(plan: FolderPlan, sessions: SessionRow[], finalize: boolean): void {
  const searchEntriesToUpsert: SearchEntry[] = [];
  const namesToSet: { id: string; name: string }[] = [];
  for (const sess of sessions) {
    // Only customTitle (Claude /title) promotes to session_meta.name — AI titles must NEVER
    // be written there or they'd overwrite the user's UI rename on the next index pass.
    searchEntriesToUpsert.push(searchEntryOf(sess));
    if (sess.customTitle) namesToSet.push({ id: sess.sessionId, name: sess.customTitle });
  }

  // Batch all DB writes to reduce lock contention
  if (sessions.length > 0) {
    cache.db.upsertCachedSessions(sessions);
  }
  if (searchEntriesToUpsert.length > 0) {
    // The DB upsert compares the existing content and replaces changed rows
    // atomically. Deleting first would force tool-only updates to reindex.
    cache.db.upsertSearchEntries(searchEntriesToUpsert);
  }
  for (const { id, name } of namesToSet) {
    cache.db.setName(id, name);
  }
  for (const sessionId of finalize ? plan.removedIds : []) {
    cache.db.deleteCachedSession(sessionId);
    cache.db.deleteSearchSession(sessionId);
  }

  restoreProjectsWithNewSessions(sessions);

  // Update folder mtime
  if (finalize) cache.db.setFolderMeta(plan.folder, plan.folderProject, plan.indexMtimeMs);
}

/** Write a planned folder's freshly read sessions and its removals. */
export function applyFolderRefresh(plan: FolderPlan, sessions: SessionRow[], finalize: boolean = true): void {
  // Cache rows and their search documents must commit together. Otherwise a
  // worker stopped between the two writes could leave an apparently current
  // transcript permanently absent from search on the next pass.
  const { withImmediateTransaction } = cache.db;
  if (withImmediateTransaction) {
    withImmediateTransaction(() => {
      applyFolderRefreshImpl(plan, sessions, finalize);
    });
    return;
  }
  applyFolderRefreshImpl(plan, sessions, finalize);
}

/** Read a plan's new or changed transcripts on this thread. */
export function readPlannedSessions(plan: FolderPlan): SessionRow[] {
  const h = harnesses.getHarness(plan.harnessId);
  const sessions: SessionRow[] = [];
  for (const { filePath, sessionId } of plan.toRead) {
    // The cached row carries the resume state, so an append costs the size of
    // the append rather than the size of the file. Fetched per changed session
    // on purpose: a folder holds thousands of sessions and only a couple
    // change per flush.
    const sess = h.readSessionFile(filePath, plan.folder, plan.folderProject, cache.db.getCachedSession(sessionId));
    if (sess) sessions.push(sess);
  }
  return sessions;
}

/** The cached rows of a CLI whose title is not the one it keeps now. */
function staleTitles(harnessId: string, titles: Map<string, string>) {
  return cache.db.getAllCached().flatMap((row) => {
    if ((row.runtime || harnesses.DEFAULT_HARNESS) !== harnessId) return [];
    const title = titles.get(row.sessionId) || null;
    return (row.aiTitle || null) === title ? [] : [{ row, title }];
  });
}

/** The search document takes the new title too, under the name the user gave when there is one. */
function retitleInSearch(row: CachedRow, name: string | null | undefined, title: string | null): void {
  if (!cache.db.updateSearchTitle) return;
  const displayTitle = name || title || '';
  cache.db.updateSearchTitle(row.sessionId, 'session', (displayTitle ? displayTitle + ' ' : '') + (row.summary || ''));
}

/**
 * Pull titles stored outside transcripts into the shared cache.
 *
 * Codex writes automatic names and `/rename` changes to session_index.jsonl,
 * not to a rollout. Keeping them in aiTitle preserves the established title
 * precedence: a name set in Axiboard still wins, while Codex's latest title
 * wins over the first-prompt summary.
 */
export function refreshHarnessTitles(harness: TitleSource): number {
  if (cache.indexer) {
    cache.indexer.titles(harness.id);
    return 0;
  }
  if (!harness.readSessionTitles || !cache.db.updateCachedAiTitle) return 0;
  const titles = harness.readSessionTitles();
  if (!(titles instanceof Map)) return 0; // unreadable: retain the last good data

  const metaMap = cache.db.getAllMeta();
  let changed = 0;
  for (const { row, title } of staleTitles(harness.id, titles)) {
    changed += cache.db.updateCachedAiTitle(row.sessionId, title, harness.id);
    retitleInSearch(row, metaMap.get(row.sessionId)?.name, title);
  }
  return changed;
}
