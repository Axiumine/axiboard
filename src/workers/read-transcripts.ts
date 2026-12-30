// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as threads from 'worker_threads';
import type { Harness, SessionRow } from '../main/harnesses/types';
import { narrowed } from '../common/narrow';
import { isRecord, messageOf } from '../common/unknown-values';
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports, which has no type for an import
const { getHarness } = require('../main/harnesses') as { getHarness: (harnessId?: string) => Harness };

interface ReadTranscriptsData {
  plans: {
    folder: string;
    harnessId: string;
    folderProject: string | null;
    files: { filePath: string; prev: SessionRow | null }[];
  }[];
}

if (!threads.parentPort) throw new Error('read-transcripts must run in a worker thread');
const port = threads.parentPort;
const isReadData = (value: unknown): value is ReadTranscriptsData => isRecord(value);

// What the thread was started with (session-cache.ts). Node declares it as anything.
const data = narrowed(Reflect.get(threads, 'workerData'), isReadData, 'the plans to read');

// Reads the transcripts a reconcile pass planned, one folder at a time, and
// reports each folder as soon as it is read. The main thread owns the
// database and writes the sessions.
data.plans.forEach((plan, index) => {
  try {
    const h = getHarness(plan.harnessId);
    const sessions: unknown[] = [];
    for (const { filePath, prev } of plan.files) {
      const s = h.readSessionFile(filePath, plan.folder, plan.folderProject, prev);
      if (s) sessions.push(s);
    }
    port.postMessage({ type: 'folder', index, sessions });
  } catch (err) {
    port.postMessage({ type: 'folder', index, error: messageOf(err) });
  }
});
port.postMessage({ type: 'done' });
