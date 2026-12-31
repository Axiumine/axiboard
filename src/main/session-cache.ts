// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The session cache: what the app knows of every CLI's sessions without reading them again. Its parts are the
// session-cache-*.ts modules; this one takes what the app gives (init), and keeps the cache in step with the disk.

import { Worker } from 'worker_threads';
import { worker as workerPath } from './app-paths';
import { refreshHarnessTitles, applyFolderRefresh, initializeHiddenProjectTimestamps, readPlannedSessions } from './session-cache-apply';
import { folderChanged, listAllFolders, planFolderRefresh } from './session-cache-folders';
import { indexFoldersInWorker } from './session-cache-index';
import { buildProjectsFromCache } from './session-cache-projects';
import { cache, disabledHarnessIds, harnesses, notifyRendererProjectsChanged, sendStatus, setCache, setRuntime } from './session-cache-state';
import type { FolderPlan, Harness, HarnessRegistry, SessionCacheContext, SessionCacheDb } from './session-cache-state';
import { backgroundFolders, pendingRead, populateCacheViaWorker, resetBackgroundFailure, startBackgroundRead } from './session-cache-workers';

export { indexFoldersInWorker, refreshHarnessTitles, sendStatus };
/** @public main.ts takes these off the module object it requires, which Knip does not follow. */
export { buildProjectsFromCache, initializeHiddenProjectTimestamps, populateCacheViaWorker };
/** @public The tests read these from here, by a path knip does not follow. */
export { notifyRendererProjectsChanged };
export type { SessionCacheDb };

// harnesses/index keeps a CommonJS module.exports object (tests reassign its
// members), so it is required and typed here rather than imported.
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports, which has no type for an import
const { getHarness, DEFAULT_HARNESS, harnessForFolder, availableHarnesses } = require('./harnesses') as HarnessRegistry;

setRuntime({ getHarness, DEFAULT_HARNESS, harnessForFolder, availableHarnesses }, (name, workerData) => new Worker(workerPath(name), { workerData }));

// A reconcile pass that has to re-read more than this many bytes of
// transcripts reads them on a worker thread. Ordinary passes re-read a few
// changed files and stay inline. A cleared cache can mean gigabytes (a Codex
// transcript is re-read whole), which would stall the window and terminals.
const INLINE_READ_LIMIT_BYTES = 64 * 1024 * 1024;

/**
 * Session cache module.
 * Call init(ctx) once with the shared context object.
 */
export function init(ctx: SessionCacheContext): void {
  setCache({
    indexer: ctx.indexer || null,
    projectsDir: ctx.PROJECTS_DIR,
    claudeRoots: ctx.claudeRoots || (() => [ctx.PROJECTS_DIR]),
    activeSessions: ctx.activeSessions,
    log: ctx.log,
    // As they are now: what the app gave is what the cache calls.
    db: { ...ctx.db },
    inlineReadLimitBytes: ctx.inlineReadLimitBytes ?? INLINE_READ_LIMIT_BYTES,
  });
  resetBackgroundFailure();
}

/**
 * The folders of a database CLI that changed since they were indexed. A change
 * to its database names no session, so this is how a watcher knows what to
 * refresh: every folder the CLI lists, plus those only the cache still knows
 * (a project whose last session went away has to be refreshed to be dropped),
 * whose stamp moved.
 * @public app/harness-watchers.ts and app/late-harness-watch.ts call it on the module object that main.ts hands them, which Knip does not follow.
 */
export function changedFolders(harness: Harness): string[] {
  const metaMap = cache.db.getAllFolderMeta();
  const folders = new Set(harness.listFolders());
  for (const folder of metaMap.keys()) {
    if (harness.folderPrefix && folder.startsWith(harness.folderPrefix)) folders.add(folder);
  }
  return [...folders].filter((folder) => folderChanged(harness, folder, metaMap.get(folder)));
}

/**
 * Refresh a single folder incrementally: only re-read changed/new transcripts
 * @public main.ts takes it off the module object it requires, which Knip does not follow.
 */
export function refreshFolder(folder: string): unknown {
  if (cache.indexer) return cache.indexer.folder(folder);
  const plan = planFolderRefresh(folder);
  if (plan) applyFolderRefresh(plan, readPlannedSessions(plan));
}

/** What refreshing the folders that changed since they were indexed involves. */
function staleFolderPlans(): FolderPlan[] {
  const metaMap = cache.db.getAllFolderMeta();
  const plans: FolderPlan[] = [];

  for (const folder of listAllFolders()) {
    if (backgroundFolders.has(folder)) continue;
    try {
      const meta = metaMap.get(folder);
      if (folderChanged(harnesses.harnessForFolder(folder), folder, meta)) {
        const plan = planFolderRefresh(folder);
        if (plan) plans.push(plan);
      }
    } catch (err) {
      // One unreadable folder must not stop the rest — before this loop was
      // per-harness, a single bad directory aborted the whole pass.
      console.error('Error reconciling folder', folder, err);
    }
  }
  return plans;
}

/** Reads and writes on this thread the plans that are not a worker's. */
function applyHere(plans: FolderPlan[], inBackground: boolean): void {
  for (const plan of plans) {
    // While another worker is still busy, these wait for a later pass.
    if (inBackground && plan.toRead.length) continue;
    try {
      applyFolderRefresh(plan, readPlannedSessions(plan));
    } catch (err) {
      console.error('Error reconciling folder', plan.folder, err);
    }
  }
}

/**
 * Reconcile the cache with the filesystem.
 *
 * Re-indexes only folders that are new or whose newest .jsonl is newer than what
 * we last indexed — a cheap, stat-only gate when nothing changed. This is what
 * keeps sessions from silently going missing: a project folder that changed while
 * the app was closed, or that predates the build which first indexed it, is
 * otherwise never picked up, because the cold-start full scan
 * (populateCacheViaWorker) only runs when the cache is completely empty.
 *
 * When the pass has more than INLINE_READ_LIMIT_BYTES to re-read, the reads
 * run on a worker and this returns a promise that settles once they are
 * written; otherwise everything is written before it returns null.
 * @public main.ts takes it off the module object it requires, which Knip does not follow.
 */
export function reconcileCacheFromFilesystem(): unknown {
  if (cache.indexer) return cache.indexer.reconcile();
  const plans = staleFolderPlans();
  applyHere(plans, startBackgroundRead(plans));

  // Some harness metadata changes without touching a transcript. This remains
  // necessary even when every folder above was skipped by the mtime gate.
  const disabled = disabledHarnessIds();
  for (const h of harnesses.availableHarnesses()) {
    if (!disabled.has(h.id)) refreshHarnessTitles(h);
  }
  return pendingRead();
}
