// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Folder and session stamps of the session cache (session-cache.ts), and what refreshing a folder involves.
//
// What the indexer knows about a folder without reading a transcript. For a
// CLI with one file per session that is the filesystem (mtimes, the file
// list); a CLI keeping sessions in a database answers itself through the
// optional hooks described in harnesses/index.js.

import path from 'path';
import fs from 'fs';
import { getFolderIndexMtimeMs, transcriptGrewPast } from './folder-index-state';
import { claudeFolderPath } from './claude-accounts';
import { narrowed } from '../common/narrow';
import { cache, disabledHarnessIds, harnesses } from './session-cache-state';
import type { CachedRow, FolderMeta, FolderPlan, Harness, SessionRow, SessionStamp } from './session-cache-state';

/**
 * Folder key → the directory holding its transcripts.
 *
 * Claude's root is the injected PROJECTS_DIR, not claude.sessionsRoot(): init()
 * is handed that path so tests and the dev data-dir override can repoint it, and
 * resolving through the harness default would quietly ignore them. The key of
 * another account's folder is its whole path. Prefixed keys belong to a harness
 * with a fixed root of its own, so those do go through it.
 */
function resolveFolderPath(folder: string): string {
  const h = harnesses.harnessForFolder(folder);
  if (!h.folderPrefix) return claudeFolderPath(cache.projectsDir, folder);
  return h.folderPath(folder.slice(h.folderPrefix.length));
}

export function folderExists(h: Harness, folder: string): boolean {
  return h.folderExists ? h.folderExists(folder) : fs.existsSync(resolveFolderPath(folder));
}

function folderIndexStamp(h: Harness, folder: string): number {
  return h.folderStamp ? h.folderStamp(folder) : getFolderIndexMtimeMs(resolveFolderPath(folder));
}

/**
 * Has the folder changed since it was indexed? A file mtime only moves
 * forward, so a newer one is a change; a database stamp is compared for
 * equality, because deleting a session can lower it.
 */
export function folderChanged(h: Harness, folder: string, meta: FolderMeta | undefined): boolean {
  if (!meta) return true;
  const now = folderIndexStamp(h, folder);
  const then = meta.indexMtimeMs || 0;
  return h.folderStamp ? now !== then : now > then;
}

/** Every session of a folder, with the stamp (its fileMtime) to compare against the cache. */
function sessionStamps(h: Harness, folder: string, folderPath: string): SessionStamp[] {
  if (h.listSessionStamps) return h.listSessionStamps(folder);
  const out: SessionStamp[] = [];
  for (const filePath of h.listTranscripts(folderPath)) {
    // Derived from the file name, so this costs no read — which is the whole
    // point of the mtime gate in planFolderRefresh.
    const sessionId = h.sessionIdFromPath(filePath);
    if (!sessionId) continue;
    // A file that cannot be stat'ed is still there: not read, but not removed.
    let stat: fs.Stats | null = null;
    try {
      stat = fs.statSync(filePath);
    } catch {
      /* It stays without a stamp. */
    }
    out.push({ sessionId, locator: filePath, stamp: stat ? stat.mtime.toISOString() : null, size: stat ? stat.size : 0 });
  }
  return out;
}

/** The stamp of a session read moments ago, to tell whether it changed meanwhile. */
export function currentSessionStamp(h: Harness, session: SessionRow, filePath: string | undefined): string | null {
  if (h.sessionStamp) return h.sessionStamp(session);
  try {
    return fs.statSync(narrowed(filePath, (value): value is string => typeof value === 'string', 'the path of a transcript')).mtime.toISOString();
  } catch {
    return null;
  }
}

/** The folders of Claude's sessions, of every account. */
function claudeFolders(): string[] {
  const folders: string[] = [];
  for (const root of cache.claudeRoots()) {
    try {
      for (const d of fs.readdirSync(root, { withFileTypes: true })) {
        if (d.isDirectory() && d.name !== '.git') folders.push(root === cache.projectsDir ? d.name : path.join(root, d.name));
      }
    } catch {
      /* An account with no conversation yet has no folder. */
    }
  }
  return folders;
}

/**
 * Every folder key worth indexing, across every harness available here.
 *
 * Claude's come from the injected PROJECTS_DIR rather than its own root, for
 * the same reason resolveFolderPath does — see the note there — and from the
 * folder of every other account (claude-accounts.ts). A harness whose
 * home directory is missing contributes nothing and costs one existsSync.
 */
export function listAllFolders(): string[] {
  const disabled = disabledHarnessIds();
  const folders: string[] = disabled.has(harnesses.DEFAULT_HARNESS) ? [] : claudeFolders();
  for (const h of harnesses.availableHarnesses()) {
    if (!h.folderPrefix) continue; // the unprefixed namespace is PROJECTS_DIR, above
    if (disabled.has(h.id)) continue;
    try {
      folders.push(...h.listFolders());
    } catch {
      /* One CLI that cannot list leaves the others theirs. */
    }
  }
  return folders;
}

/** Whether a cached session is as it was read. An append in the clock tick of the last read leaves the mtime as it was: the size tells. */
const isUnchanged = (cached: CachedRow, stamp: string | number, size: number | undefined): boolean => cached.fileMtime === stamp && !transcriptGrewPast(cached.indexedBytes, size || 0);

/** Of a folder's sessions, the ids of those there are and those to read again. */
function compareWithCache(stamps: SessionStamp[], cachedMap: Map<string, CachedRow>, force: boolean) {
  const currentIds = new Set<string>();
  const toRead: FolderPlan['toRead'] = [];

  for (const { sessionId, locator, stamp, size } of stamps) {
    currentIds.add(sessionId);
    if (stamp == null) continue;
    const cached = cachedMap.get(sessionId);
    if (!force && cached && isUnchanged(cached, stamp, size)) continue;
    // filePath is whatever readSessionFile takes: a path, or the harness's locator.
    toRead.push({ filePath: locator, sessionId, size: size || 0 });
  }
  return { currentIds, toRead };
}

/**
 * Work out what refreshing a folder involves without reading a transcript:
 * which files are new or changed (stat only) and which cached sessions lost
 * their file. Null when the folder has nothing to index.
 */
export function planFolderRefresh(folder: string, force: boolean = false): FolderPlan | null {
  const h = harnesses.harnessForFolder(folder);
  const folderPath = resolveFolderPath(folder);
  if (!folderExists(h, folder)) {
    cache.db.deleteCachedFolder(folder);
    cache.db.deleteSearchFolder(folder);
    return null;
  }
  // Never mark writes that arrive during this pass as already indexed. The
  // Claude parser deliberately stops at its initial file size; a later append
  // must remain visible to reconciliation even if its watcher event is missed.
  const indexMtimeMs = folderIndexStamp(h, folder);

  // For Claude a folder IS a project, and one with no readable cwd is unusable.
  // A codex folder is a date spanning many projects, so there is no folder-level
  // project to derive — each transcript carries its own, and folderProject stays
  // null (which is also what cache_meta records for it).
  const folderProject = h.deriveProjectPath(folderPath, folder);
  if (h.groupsByProject && !folderProject) {
    cache.db.setFolderMeta(folder, null, indexMtimeMs);
    return null;
  }

  // Get what's currently cached for this folder
  const cachedSessions = cache.db.getCachedByFolder(folder);
  const cachedMap = new Map(cachedSessions.map((row) => [row.sessionId, row])); // its fileMtime: the invalidation key

  const { currentIds, toRead } = compareWithCache(sessionStamps(h, folder, folderPath), cachedMap, force);

  // Sessions whose transcripts were deleted
  const removedIds = [...cachedMap.keys()].filter((sessionId) => !currentIds.has(sessionId));

  return { folder, harnessId: h.id, folderProject, indexMtimeMs, toRead, removedIds };
}
