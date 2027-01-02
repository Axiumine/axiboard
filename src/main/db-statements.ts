// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The statements of the database (db.ts), by what they are about.

import type Database from 'better-sqlite3';
import type { SessionCacheFolderRow, SessionCacheInfoRow, SessionCacheListRow, SessionCacheRow } from './db-session-rows';
import type { Bind, CacheMetaRow, PlanLinkRow, ProjectFolderRow, ProjectRow, ScheduleRow, SearchHitRow, SearchMapRow, SessionMetaRow, SlugSessionRow, TrackRow } from './db-types';
import type { PlanDocRevisionRow, PlanDocRow, PlanEntryRow, PlanImportInput, PlanImportRow } from './plan-types';

function metaStatements(db: Database.Database) {
  return {
    get: db.prepare<[string], SessionMetaRow>('SELECT * FROM session_meta WHERE sessionId = ?'),
    getAll: db.prepare<[], SessionMetaRow>('SELECT * FROM session_meta'),
    upsertName: db.prepare<[string, string | null]>(`
    INSERT INTO session_meta (sessionId, name) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET name = excluded.name
  `),
    // A pin takes the tint given; an unpin drops its tint, so the next pin draws
    // again. Either way the session loses its place in the pinned order: pinned
    // again, it comes after the ordered ones.
    upsertStar: db.prepare<{ sessionId: string; tint: number }>(`
    INSERT INTO session_meta (sessionId, starred, starTint) VALUES (@sessionId, 1, @tint)
    ON CONFLICT(sessionId) DO UPDATE SET
      starred = CASE WHEN starred = 1 THEN 0 ELSE 1 END,
      starTint = CASE WHEN starred = 1 THEN NULL ELSE @tint END,
      pinRank = NULL
  `),
    setPinRank: db.prepare<[number, string]>('UPDATE session_meta SET pinRank = ? WHERE sessionId = ? AND starred = 1'),
    starTints: db.prepare<[string], { starTint: number }>('SELECT starTint FROM session_meta WHERE starred = 1 AND starTint IS NOT NULL AND sessionId != ?'),
    upsertArchived: db.prepare<[string, number]>(`
    INSERT INTO session_meta (sessionId, archived) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET archived = excluded.archived
  `),
  };
}

function cacheStatements(db: Database.Database) {
  return {
    // Session cache statements
    cacheCount: db.prepare<[], { cnt: number }>('SELECT COUNT(*) as cnt FROM session_cache'),
    // Frequent sidebar/title refreshes do not need the potentially large search
    // text or parser state. Keep the harness and transcript-location fields.
    cacheGetAll: db.prepare<[], SessionCacheListRow>(`
    SELECT sessionId, folder, projectPath, summary, firstPrompt, created, modified,
           messageCount, slug, aiTitle, fileMtime, runtime, sessionFile
    FROM session_cache
  `),
    cacheUpsert: db.prepare<Bind[]>(`
    INSERT INTO session_cache (sessionId, folder, projectPath, summary, firstPrompt, created, modified, messageCount, slug, aiTitle, fileMtime, runtime, sessionFile, customTitle, textContent, headHash, indexedBytes, firstTimestamp, lastTimestamp, headTexts, tailTexts)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET
      folder = excluded.folder, projectPath = excluded.projectPath,
      summary = excluded.summary, firstPrompt = excluded.firstPrompt,
      created = excluded.created, modified = excluded.modified,
      messageCount = excluded.messageCount, slug = excluded.slug,
      aiTitle = excluded.aiTitle, fileMtime = excluded.fileMtime,
      runtime = excluded.runtime, sessionFile = excluded.sessionFile,
      customTitle = excluded.customTitle, textContent = excluded.textContent,
      headHash = excluded.headHash, indexedBytes = excluded.indexedBytes,
      firstTimestamp = excluded.firstTimestamp, lastTimestamp = excluded.lastTimestamp,
      headTexts = excluded.headTexts, tailTexts = excluded.tailTexts
  `),
    // Every Claude session with a slug, for linking plan-mode plans (named
    // <slug>.md) to their session, folder and project (plans-source.js).
    cacheGetSlugSessions: db.prepare<[], SlugSessionRow>(`
    SELECT c.slug, c.sessionId, c.projectPath, c.created, c.modified, m.projectId, m.archived
    FROM session_cache c LEFT JOIN session_meta m ON m.sessionId = c.sessionId
    WHERE c.slug IS NOT NULL AND c.slug != ''
  `),
    cacheGetOneIn: db.prepare<[string], { sessionId: string }>('SELECT sessionId FROM session_cache WHERE projectPath = ? LIMIT 1'),
    cacheGetByFolder: db.prepare<[string], SessionCacheFolderRow>('SELECT sessionId, fileMtime, indexedBytes FROM session_cache WHERE folder = ?'),
    cacheGetSession: db.prepare<[string], SessionCacheRow>('SELECT * FROM session_cache WHERE sessionId = ?'),
    // The same without textContent, the session's whole text: copying megabytes at each look stops the main thread.
    cacheGetSessionInfo: db.prepare<[string], SessionCacheInfoRow>(`
    SELECT sessionId, folder, projectPath, summary, firstPrompt, created, modified, messageCount, slug, aiTitle, fileMtime, runtime,
      sessionFile, customTitle, headHash, indexedBytes, firstTimestamp, lastTimestamp, headTexts, tailTexts
    FROM session_cache WHERE sessionId = ?
  `),
    cacheUpdateAiTitle: db.prepare<[string | null, string, string]>('UPDATE session_cache SET aiTitle = ? WHERE sessionId = ? AND runtime = ?'),
    cacheDeleteSession: db.prepare<[string]>('DELETE FROM session_cache WHERE sessionId = ?'),
    cacheDeleteFolder: db.prepare<[string]>('DELETE FROM session_cache WHERE folder = ?'),
  };
}

function cacheMetaStatements(db: Database.Database) {
  return {
    // Cache meta statements
    metaGet: db.prepare<[string], CacheMetaRow>('SELECT * FROM cache_meta WHERE folder = ?'),
    metaGetAll: db.prepare<[], CacheMetaRow>('SELECT * FROM cache_meta'),
    metaUpsert: db.prepare<[string, string | null, number | null]>(`
    INSERT INTO cache_meta (folder, projectPath, indexMtimeMs)
    VALUES (?, ?, ?)
    ON CONFLICT(folder) DO UPDATE SET
      projectPath = excluded.projectPath, indexMtimeMs = excluded.indexMtimeMs
  `),
    metaDelete: db.prepare<[string]>('DELETE FROM cache_meta WHERE folder = ?'),
  };
}

function searchStatements(db: Database.Database) {
  return {
    // FTS search statements
    searchDeleteBySession: db.prepare<[string]>("DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = 'session' AND id = ?)"),
    searchMapDeleteBySession: db.prepare<[string]>("DELETE FROM search_map WHERE type = 'session' AND id = ?"),
    searchDeleteByFolder: db.prepare<[string]>("DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = 'session' AND folder = ?)"),
    searchMapDeleteByFolder: db.prepare<[string]>("DELETE FROM search_map WHERE type = 'session' AND folder = ?"),
    searchDeleteByType: db.prepare<[string]>('DELETE FROM search_fts WHERE rowid IN (SELECT rowid FROM search_map WHERE type = ?)'),
    searchMapDeleteByType: db.prepare<[string]>('DELETE FROM search_map WHERE type = ?'),
    searchInsertFts: db.prepare<[number | bigint, string, string]>('INSERT OR REPLACE INTO search_fts(rowid, title, body) VALUES (?, ?, ?)'),
    searchInsertMap: db.prepare<[string, string, string | null]>('INSERT OR REPLACE INTO search_map(id, type, folder) VALUES (?, ?, ?)'),
    searchMapLookup: db.prepare<[string, string], SearchMapRow>('SELECT rowid, folder FROM search_map WHERE id = ? AND type = ?'),
    searchContentMatches: db.prepare<[number, string, string], Record<string, number>>('SELECT 1 FROM search_fts WHERE rowid = ? AND title = ? AND body = ?'),
    searchUpdateTitle: db.prepare<[string, string, string]>('UPDATE search_fts SET title = ? WHERE rowid = (SELECT rowid FROM search_map WHERE id = ? AND type = ?)'),
    searchDeleteByRowid: db.prepare<[number]>('DELETE FROM search_fts WHERE rowid = ?'),
    searchMapDeleteByRowid: db.prepare<[number]>('DELETE FROM search_map WHERE rowid = ?'),
    searchQuery: db.prepare<[string, string, string | null, string | null, number], SearchHitRow>(`
    SELECT search_map.id, snippet(search_fts, 1, '<mark>', '</mark>', '...', 40) as snippet
    FROM search_fts
    JOIN search_map ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = ? AND search_fts MATCH ?
      AND (? IS NULL OR search_map.id IN (SELECT value FROM json_each(?)))
    ORDER BY rank
    LIMIT ?
  `),
    searchSessionIds: db.prepare<[string, string], { id: string }>(`
    SELECT search_map.id
    FROM search_map
    CROSS JOIN search_fts ON search_fts.rowid = search_map.rowid
    WHERE search_map.type = 'session'
      AND search_map.id IN (SELECT value FROM json_each(?))
      AND search_fts MATCH ?
  `),
  };
}

function settingsStatements(db: Database.Database) {
  return {
    // Settings statements
    settingsGet: db.prepare<[string], { value: string }>('SELECT value FROM settings WHERE key = ?'),
    settingsUpsert: db.prepare<[string, string]>(`
    INSERT INTO settings (key, value) VALUES (?, ?)
    ON CONFLICT(key) DO UPDATE SET value = excluded.value
  `),
    settingsDelete: db.prepare<[string]>('DELETE FROM settings WHERE key = ?'),
  };
}

function projectStatements(db: Database.Database) {
  return {
    // Project statements
    projectList: db.prepare<[], ProjectRow>('SELECT * FROM projects ORDER BY created'),
    projectGet: db.prepare<[string], ProjectRow>('SELECT * FROM projects WHERE id = ?'),
    projectGetBySlug: db.prepare<[string], ProjectRow>('SELECT * FROM projects WHERE slug = ?'),
    projectInsert: db.prepare<[string, string, string, string, string, number, string | null, string, string]>(`
    INSERT INTO projects (id, name, slug, root, status, sharedBranch, branchName, created, modified)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
    projectDelete: db.prepare<[string]>('DELETE FROM projects WHERE id = ?'),
    projectFoldersList: db.prepare<[string], ProjectFolderRow>('SELECT * FROM project_folders WHERE projectId = ? ORDER BY sortOrder, path'),
    projectFoldersListAll: db.prepare<[], ProjectFolderRow>('SELECT * FROM project_folders ORDER BY projectId, sortOrder, path'),
    projectFolderUpsert: db.prepare<[string, string, string, string | null, string | null, number]>(`
    INSERT INTO project_folders (projectId, path, mode, sourcePath, branch, sortOrder)
    VALUES (?, ?, ?, ?, ?, ?)
    ON CONFLICT(projectId, path) DO UPDATE SET
      mode = excluded.mode, sourcePath = excluded.sourcePath,
      branch = excluded.branch, sortOrder = excluded.sortOrder
  `),
    projectFolderDelete: db.prepare<[string, string]>('DELETE FROM project_folders WHERE projectId = ? AND path = ?'),
    projectFoldersDeleteByProject: db.prepare<[string]>('DELETE FROM project_folders WHERE projectId = ?'),
  };
}

function trackStatements(db: Database.Database) {
  return {
    tracksList: db.prepare<[string], TrackRow>('SELECT * FROM tracks WHERE projectId = ? ORDER BY sortOrder, created'),
    tracksListAll: db.prepare<[], TrackRow>('SELECT * FROM tracks ORDER BY projectId, sortOrder, created'),
    trackGet: db.prepare<[string], TrackRow>('SELECT * FROM tracks WHERE id = ?'),
    trackInsert: db.prepare<[string, string, string, string | null, string | null, string, number, string]>(`
    INSERT INTO tracks (id, projectId, name, cwd, cli, status, sortOrder, created)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?)
  `),
    trackDelete: db.prepare<[string]>('DELETE FROM tracks WHERE id = ?'),
    tracksDeleteByProject: db.prepare<[string]>('DELETE FROM tracks WHERE projectId = ?'),
  };
}

function scheduleStatements(db: Database.Database) {
  return {
    schedulesListAll: db.prepare<[], ScheduleRow>('SELECT * FROM schedules ORDER BY created'),
    schedulesListByProject: db.prepare<[string], ScheduleRow>('SELECT * FROM schedules WHERE projectId = ? ORDER BY created'),
    scheduleGet: db.prepare<[string], ScheduleRow>('SELECT * FROM schedules WHERE id = ?'),
    scheduleInsert: db.prepare<Bind[]>(`
    INSERT INTO schedules (id, name, projectId, trackId, cwd, prompt, every, atHour, atMinute, weekday, cron, cli, enabled, catchUp, sourceFile, lastRunAt, lastSessionId, created, sessionConfig, runAt, agentProfileId, agentApproval)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
  `),
    scheduleDelete: db.prepare<[string]>('DELETE FROM schedules WHERE id = ?'),
    scheduleImportList: db.prepare<[], { sourceFile: string }>('SELECT sourceFile FROM legacy_schedule_imports'),
    scheduleImportRecord: db.prepare<[string, string]>('INSERT OR IGNORE INTO legacy_schedule_imports (sourceFile, importedAt) VALUES (?, ?)'),
    schedulesDeleteByProject: db.prepare<[string]>('DELETE FROM schedules WHERE projectId = ?'),
    schedulesClearTrack: db.prepare<[string]>('UPDATE schedules SET trackId = NULL WHERE trackId = ?'),
    scheduleRekeySession: db.prepare<[string, string]>('UPDATE schedules SET lastSessionId = ? WHERE lastSessionId = ?'),
    scheduleLinkSet: db.prepare<[string, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, scheduleId, scheduledAt) VALUES (?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET scheduleId = excluded.scheduleId, scheduledAt = excluded.scheduledAt
  `),
    scheduleLinkClear: db.prepare<[string]>('UPDATE session_meta SET scheduleId = NULL, scheduledAt = NULL WHERE scheduleId = ?'),
  };
}

function launchStatements(db: Database.Database) {
  return {
    // Session ↔ project assignment lives on session_meta so it survives cache
    // rebuilds. name/starred/archived are left untouched by these statements.
    assignmentSet: db.prepare<[string, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, projectId, trackId) VALUES (?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET projectId = excluded.projectId, trackId = excluded.trackId
  `),
    // Who launched a session and its squad. Only these columns are written, so
    // the name, the star and the filing stay.
    launchSet: db.prepare<[string, string | null, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, launchedBy, squadId, squadName) VALUES (?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET launchedBy = excluded.launchedBy, squadId = excluded.squadId, squadName = excluded.squadName
  `),
    tokenHashSet: db.prepare<[string, string | null]>(`
    INSERT INTO session_meta (sessionId, controlTokenHash) VALUES (?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET controlTokenHash = excluded.controlTokenHash
  `),
    tokenHashOwner: db.prepare<[string], { sessionId: string }>('SELECT sessionId FROM session_meta WHERE controlTokenHash = ?'),
    opencodeTextSet: db.prepare<[string]>(`
    INSERT INTO session_meta (sessionId, opencodeText) VALUES (?, 1)
    ON CONFLICT(sessionId) DO UPDATE SET opencodeText = 1
  `),
    opencodeTextClear: db.prepare<[string]>('UPDATE session_meta SET opencodeText = NULL WHERE sessionId = ?'),
    tokenHashClear: db.prepare<[string]>('UPDATE session_meta SET controlTokenHash = NULL WHERE controlTokenHash = ?'),
    tokenHashClearAll: db.prepare<[]>('UPDATE session_meta SET controlTokenHash = NULL WHERE controlTokenHash IS NOT NULL'),
    launchMove: db.prepare<[string, string | null, string | null, string | null, string | null]>(`
    INSERT INTO session_meta (sessionId, launchedBy, squadId, squadName, controlTokenHash) VALUES (?, ?, ?, ?, ?)
    ON CONFLICT(sessionId) DO UPDATE SET launchedBy = excluded.launchedBy, squadId = excluded.squadId,
      squadName = excluded.squadName, controlTokenHash = excluded.controlTokenHash
  `),
    launchClear: db.prepare<[string]>('UPDATE session_meta SET squadId = NULL, squadName = NULL, controlTokenHash = NULL WHERE sessionId = ?'),
    launchChildrenRekey: db.prepare<[string, string]>('UPDATE session_meta SET launchedBy = ? WHERE launchedBy = ?'),
    launchCount: db.prepare<[string], { n: number }>('SELECT COUNT(*) AS n FROM session_meta WHERE launchedBy = ? AND squadId IS NOT NULL'),
    squadMembers: db.prepare<[string], { sessionId: string; squadName: string | null; launchedBy: string | null }>('SELECT sessionId, squadName, launchedBy FROM session_meta WHERE squadId = ? ORDER BY rowid'),
    assignmentClearProject: db.prepare<[string]>('UPDATE session_meta SET projectId = NULL, trackId = NULL WHERE projectId = ?'),
    assignmentClearTrack: db.prepare<[string]>('UPDATE session_meta SET trackId = NULL WHERE trackId = ?'),
  };
}

function planStatements(db: Database.Database) {
  return {
    // Plan links
    planLinkInsert: db.prepare<[string, string, string, string, string, string, string | null]>('INSERT INTO plan_links (projectId, file, itemText, sessionId, kind, at, entryId) VALUES (?, ?, ?, ?, ?, ?, ?)'),
    planLinksByProject: db.prepare<[string], PlanLinkRow>('SELECT * FROM plan_links WHERE projectId = ? ORDER BY at'),
    planLinksDeleteByProject: db.prepare<[string]>('DELETE FROM plan_links WHERE projectId = ?'),
    planLinksRekey: db.prepare<[string, string]>('UPDATE plan_links SET sessionId = ? WHERE sessionId = ?'),
    // The plan
    planDocGet: db.prepare<[string], PlanDocRow>('SELECT projectId, body, revision, updatedAt, updatedBy FROM plan_docs WHERE projectId = ?'),
    planDocUpsert: db.prepare<PlanDocRow>(`
    INSERT INTO plan_docs (projectId, body, revision, updatedAt, updatedBy) VALUES (@projectId, @body, @revision, @updatedAt, @updatedBy)
    ON CONFLICT(projectId) DO UPDATE SET body = excluded.body, revision = excluded.revision, updatedAt = excluded.updatedAt, updatedBy = excluded.updatedBy
  `),
    planRevisionInsert: db.prepare<[string, number, string, string, string | null]>('INSERT OR REPLACE INTO plan_doc_revisions (projectId, revision, body, at, by) VALUES (?, ?, ?, ?, ?)'),
    planRevisionsPrune: db.prepare<[string, number]>('DELETE FROM plan_doc_revisions WHERE projectId = ? AND revision <= ?'),
    planRevisionsList: db.prepare<[string, number], PlanDocRevisionRow>('SELECT revision, body, at, by FROM plan_doc_revisions WHERE projectId = ? ORDER BY revision DESC LIMIT ?'),
    planEntriesList: db.prepare<[string], PlanEntryRow>("SELECT * FROM plan_entries WHERE projectId = ? ORDER BY CASE kind WHEN 'phase' THEN 0 WHEN 'item' THEN 1 ELSE 2 END, phaseId, position, createdAt"),
    planEntryInsert: db.prepare<PlanEntryRow>(`
    INSERT INTO plan_entries (id, projectId, kind, phaseId, position, text, done, createdAt, createdBy, updatedAt, updatedBy, deletedAt, archivedAt)
    VALUES (@id, @projectId, @kind, @phaseId, @position, @text, @done, @createdAt, @createdBy, @updatedAt, @updatedBy, @deletedAt, @archivedAt)
  `),
    planImportInsert: db.prepare<PlanImportInput>(`
    INSERT INTO plan_imports (projectId, file, kind, importedAt, sha256, content, backupPath, revision)
    VALUES (@projectId, @file, @kind, @importedAt, @sha256, @content, @backupPath, @revision)
  `),
    planImportsList: db.prepare<[string], PlanImportRow>('SELECT * FROM plan_imports WHERE projectId = ? ORDER BY id'),
    projectPlanStoreSet: db.prepare<[string, string]>("UPDATE projects SET planStore = ?, planDatesSince = COALESCE(planDatesSince, strftime('%Y-%m-%dT%H:%M:%fZ', 'now')) WHERE id = ?"),
    planDocsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_docs WHERE projectId = ?'),
    planRevisionsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_doc_revisions WHERE projectId = ?'),
    planEntriesDeleteByProject: db.prepare<[string]>('DELETE FROM plan_entries WHERE projectId = ?'),
    planImportsDeleteByProject: db.prepare<[string]>('DELETE FROM plan_imports WHERE projectId = ?'),
  };
}

/** Every statement the stores of db.ts run, prepared once, after the tables are there. */
export function prepareStatements(db: Database.Database) {
  return {
    ...metaStatements(db),
    ...cacheStatements(db),
    ...cacheMetaStatements(db),
    ...searchStatements(db),
    ...settingsStatements(db),
    ...projectStatements(db),
    ...trackStatements(db),
    ...scheduleStatements(db),
    ...launchStatements(db),
    ...planStatements(db),
  };
}

export type Statements = ReturnType<typeof prepareStatements>;
