// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The indexing pass of the session cache (session-cache.ts).
//
// Used only inside the indexing worker. No transcript bodies cross back to the
// main process. Each small commit releases SQLite's writer lock, then rests so
// startup indexing does not monopolize CPU or disk bandwidth.

import { applyFolderRefresh, refreshHarnessTitles } from './session-cache-apply';
import { currentSessionStamp, folderChanged, folderExists, listAllFolders, planFolderRefresh } from './session-cache-folders';
import { cache, disabledHarnessIds, harnesses } from './session-cache-state';
import type { FolderMeta, FolderPlan, Harness, SessionRow } from './session-cache-state';

interface IndexFoldersOptions {
  folders?: string[];
  force?: boolean;
  progress?: (info: { text: string; count: number }) => void;
  pauseMs?: number;
}

/** What one indexing pass has done so far, and how it goes about it. */
interface Pass {
  count: number;
  changed: boolean;
  externalTitles: Map<string, Map<string, string> | null>;
  force: boolean;
  pauseMs: number;
}

/** The sessions of a folder read and not written yet. */
function createBatch(pass: Pass, plan: FolderPlan) {
  let batch: SessionRow[] = [];
  let bytes = 0;
  let batchStarted = Date.now();

  return {
    /** Returns whether the batch is full. */
    add(session: SessionRow): boolean {
      batch.push(session);
      bytes += Buffer.byteLength(session.textContent || '', 'utf8');
      return batch.length >= 8 || bytes >= 512 * 1024;
    },
    async flush(): Promise<void> {
      if (batch.length) {
        applyFolderRefresh(plan, batch, false);
        pass.count += batch.length;
        pass.changed = true;
        batch = [];
        bytes = 0;
      }
      // Rest for at least a quarter of the preceding work time as well as
      // yielding between small batches. Very large single files still stay
      // off the UI thread, and do not cause more workers to be spawned.
      // nosemgrep: ajinabraham.njsscan.eval.eval_node.eval_nodejs -- setTimeout takes a function here, not text to run
      await new Promise<void>((resolve) => setTimeout(resolve, Math.max(pass.pauseMs, (Date.now() - batchStarted) / 3)));
      batchStarted = Date.now();
    },
  };
}

/** Reads and writes a plan's transcripts; returns whether none changed while it was read. */
async function indexPlanned(pass: Pass, plan: FolderPlan, h: Harness): Promise<boolean> {
  let stable = true;
  const batch = createBatch(pass, plan);
  for (const { filePath, sessionId } of plan.toRead) {
    const s = h.readSessionFile(filePath, plan.folder, plan.folderProject, cache.db.getCachedSession(sessionId));
    if (!s) continue;
    // Include external titles in the first FTS insert, rather than
    // rewriting every Codex search document again after the initial scan.
    const titles = pass.externalTitles.get(h.id);
    if (titles instanceof Map) s.aiTitle = titles.get(s.sessionId) || null;
    // A growing transcript must remain eligible for the next pass.
    if (currentSessionStamp(h, s, filePath) !== s.fileMtime) stable = false;
    if (batch.add(s)) await batch.flush();
  }
  await batch.flush();
  return stable;
}

async function indexFolder(pass: Pass, folder: string, meta: FolderMeta | undefined): Promise<void> {
  const plan = planFolderRefresh(folder, pass.force);
  if (!plan) {
    pass.changed = true;
    return;
  }
  const h = harnesses.getHarness(plan.harnessId);
  if (!pass.externalTitles.has(h.id)) pass.externalTitles.set(h.id, h.readSessionTitles?.() || null);
  const stable = await indexPlanned(pass, plan, h);
  // Preserve the old folder watermark when a file changed during its read.
  // Its cached parser state still makes the next read incremental.
  if (!stable) plan.indexMtimeMs = meta?.indexMtimeMs || 0;
  applyFolderRefresh(plan, []);
  if (plan.removedIds.length) pass.changed = true;
}

/** Whether a folder is as it was indexed, and so is left out of a pass that is not forced. */
function isSkipped(folder: string, meta: FolderMeta | undefined, force: boolean): boolean {
  if (force || !meta) return false;
  const h = harnesses.harnessForFolder(folder);
  return folderExists(h, folder) && !folderChanged(h, folder, meta);
}

/** A CLI's titles may have changed with no transcript written. */
function refreshAllTitles(pass: Pass): void {
  for (const h of harnesses.availableHarnesses()) {
    if (!disabledHarnessIds().has(h.id) && refreshHarnessTitles(h)) pass.changed = true;
  }
}

export async function indexFoldersInWorker({ folders, force = false, progress = () => {}, pauseMs = 10 }: IndexFoldersOptions = {}): Promise<{ count: number; changed: boolean }> {
  const metaMap = cache.db.getAllFolderMeta();
  const allFolders = folders || listAllFolders();
  const pass: Pass = { count: 0, changed: false, externalTitles: new Map(), force, pauseMs };
  for (const [i, folder] of allFolders.entries()) {
    const meta = metaMap.get(folder);
    // Of all the folders, not of those named, one that is as it was indexed is left alone.
    if (!folders && isSkipped(folder, meta, force)) continue;
    progress({ text: `Indexing folders (${i + 1}/${allFolders.length})…`, count: pass.count });
    try {
      await indexFolder(pass, folder, meta);
    } catch (err) {
      // As the pass that reads in the main process: one bad folder is told and left for the next pass.
      cache.log.error('Error indexing folder', folder, err);
    }
  }
  refreshAllTitles(pass);
  return { count: pass.count, changed: pass.changed };
}
