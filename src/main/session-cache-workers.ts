// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The worker threads of the session cache (session-cache.ts): a large pass reads its transcripts on one, and the
// first scan of everything runs on another.

import { present } from '../common/present';
import { currentSessionStamp } from './session-cache-folders';
import { applyFolderRefresh, refreshHarnessTitles, restoreProjectsWithNewSessions, searchEntryOf } from './session-cache-apply';
import { cache, harnesses, notifyRendererProjectsChanged, sendStatus, startWorker } from './session-cache-state';
import type { FolderPlan, SessionRow } from './session-cache-state';

/** What the worker that reads transcripts says. */
interface ReadWorkerMessage {
  type: string;
  index: number;
  sessions: SessionRow[];
  error?: string;
}

interface ScanResult {
  folder: string;
  projectPath: string;
  sessions: SessionRow[];
  indexMtimeMs: number;
}

type ScanWorkerMessage = { type: 'progress'; text: string; ok?: undefined } | { ok: true; results: ScanResult[]; type?: undefined } | { ok: false; error: string; type?: undefined };

let backgroundRead: Promise<void> | null = null; // resolves when the worker has reported every folder
export const backgroundFolders = new Set<string>(); // folders the worker owns until it reports them
let backgroundReadFailed = false; // after a worker failure, read inline as before

export function resetBackgroundFailure(): void {
  backgroundReadFailed = false;
}

/** The read a worker is doing, if one is. */
export const pendingRead = (): Promise<void> | null => backgroundRead;

function endBackgroundRead(total: number, error: string | null | undefined): void {
  // Folders the worker never reported are planned again by the next pass.
  backgroundFolders.clear();
  backgroundRead = null;
  if (error) {
    backgroundReadFailed = true;
    console.error('Background session read failed:', error);
    sendStatus('Reading sessions failed: ' + error, 'error');
  } else {
    sendStatus(`Read ${total} sessions`, 'done');
    // A timer of a test's has no unref.
    const timer: { unref?: () => void } = setTimeout(() => {
      sendStatus('');
    }, 5000);
    timer.unref?.();
  }
  notifyRendererProjectsChanged('sessions');
}

/** Writes what the worker read of one folder. */
function applyRead(plan: FolderPlan, msg: ReadWorkerMessage): void {
  if (msg.error) {
    console.error('Error reconciling folder', plan.folder, msg.error);
  } else {
    try {
      // A transcript written to after the worker read it is left for the
      // next pass: its cached mtime stays stale, so it is read again.
      const h = harnesses.getHarness(plan.harnessId);
      const sessions = msg.sessions.filter((s) => currentSessionStamp(h, s, s.sessionFile) === s.fileMtime);
      applyFolderRefresh(plan, sessions);
      refreshHarnessTitles(harnesses.getHarness(plan.harnessId));
    } catch (err) {
      console.error('Error reconciling folder', plan.folder, err);
    }
  }
  backgroundFolders.delete(plan.folder);
}

/**
 * Read the planned transcripts on a worker thread. The database lives on this
 * thread, so each folder's sessions are written here as the worker reports it.
 */
function readInBackground(plans: FolderPlan[]): Promise<void> {
  const total = plans.reduce((n, plan) => n + plan.toRead.length, 0);
  for (const plan of plans) backgroundFolders.add(plan.folder);
  sendStatus(`Reading ${total} sessions…`, 'active');

  return new Promise<void>((resolve) => {
    const worker = startWorker('read-transcripts', {
      plans: plans.map((plan) => ({
        folder: plan.folder,
        harnessId: plan.harnessId,
        folderProject: plan.folderProject,
        files: plan.toRead.map(({ filePath, sessionId }) => ({ filePath, prev: cache.db.getCachedSession(sessionId) })),
      })),
    });

    let finished = false;
    function finish(error?: string | null): void {
      if (finished) return;
      finished = true;
      endBackgroundRead(total, error);
      resolve();
    }

    worker.on('message', (msg: ReadWorkerMessage) => {
      if (msg.type === 'done') {
        finish();
        return;
      }
      if (msg.type === 'folder') applyRead(present(plans[msg.index], 'the plan the worker read'), msg);
    });
    worker.on('error', (err: Error) => {
      finish(err.message);
    });
    worker.on('exit', (code: number) => {
      finish(code === 0 ? null : `worker exited with code ${code}`);
    });
  });
}

/** Gives the plans to a worker when they have too much to read here; returns whether they are a worker's to read. */
export function startBackgroundRead(plans: FolderPlan[]): boolean {
  const bytesToRead = plans.reduce((sum, plan) => sum + plan.toRead.reduce((n, f) => n + f.size, 0), 0);
  const inBackground = bytesToRead > cache.inlineReadLimitBytes && !backgroundReadFailed;
  if (inBackground && !backgroundRead) {
    backgroundRead = readInBackground(plans.filter((plan) => plan.toRead.length));
  }
  return inBackground;
}

// --- Worker-based cache population (non-blocking) ---
let populatingCache = false;

/** Writes what the scan found of one folder; returns how many sessions. */
function writeScanned({ folder, projectPath, sessions, indexMtimeMs }: ScanResult): number {
  cache.db.deleteCachedFolder(folder);
  cache.db.deleteSearchFolder(folder);
  if (sessions.length > 0) {
    cache.db.upsertCachedSessions(sessions);
    for (const s of sessions) {
      // Only JSONL custom-title (genuine user title) promotes to the DB name column.
      // AI titles must not — see refreshFolder for the rationale.
      if (s.customTitle) cache.db.setName(s.sessionId, s.customTitle);
    }
    cache.db.upsertSearchEntries(sessions.map(searchEntryOf));
  }
  restoreProjectsWithNewSessions(sessions);
  cache.db.setFolderMeta(folder, projectPath, indexMtimeMs);
  return sessions.length;
}

function onScanMessage(msg: ScanWorkerMessage): void {
  // Progress updates from worker
  if (msg.type === 'progress') {
    sendStatus(msg.text, 'active');
    return;
  }

  if (!msg.ok) {
    console.error('Worker scan error:', msg.error);
    sendStatus('Scan failed: ' + msg.error, 'error');
    populatingCache = false;
    return;
  }

  sendStatus(`Indexing ${msg.results.length} projects\u2026`, 'active');

  // Write results to DB on main thread (fast)
  let sessionCount = 0;
  for (const result of msg.results) sessionCount += writeScanned(result);

  populatingCache = false;
  sendStatus(`Indexed ${sessionCount} sessions across ${msg.results.length} projects`, 'done');
  // Clear status after a few seconds
  setTimeout(() => {
    sendStatus('');
  }, 5000);
  notifyRendererProjectsChanged();
}

export function populateCacheViaWorker(): unknown {
  if (cache.indexer) return cache.indexer.populate();
  if (populatingCache) return;
  populatingCache = true;
  sendStatus('Scanning projects\u2026', 'active');

  const worker = startWorker('scan-projects', { projectsDir: cache.projectsDir });

  worker.on('message', onScanMessage);

  worker.on('error', (err: Error) => {
    console.error('Worker error:', err);
    sendStatus('Worker error: ' + err.message, 'error');
    populatingCache = false;
  });

  // If the worker exits abnormally (SIGSEGV, OOM, uncaught exception) without
  // sending a message, neither the 'message' nor 'error' handler will fire.
  // Reset the flag here to prevent a permanent lockout where the session list
  // stays empty because populateCacheViaWorker() returns immediately.
  worker.on('exit', (code: number) => {
    if (populatingCache) {
      populatingCache = false;
      if (code !== 0) {
        sendStatus('Scan worker exited unexpectedly', 'error');
      }
    }
  });
}
