// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as threads from 'worker_threads';
import type Database from 'better-sqlite3';
import { ActivityScan, type ScanDb } from '../main/activity/scan';
import { ActivityStore } from '../main/activity/store';
import type { Harness } from '../main/harnesses/types';
import { maintain, type MaintenanceJob } from '../main/maintenance/jobs';
import { keepingPullRequests, SessionPullRequests } from '../main/session-pull-requests';
import { init, indexFoldersInWorker, refreshHarnessTitles } from '../main/session-cache';
import { createClaudeAccounts } from '../main/claude-accounts';
import { narrowed } from '../common/narrow';
import { fieldsOf, isRecord, messageOf } from '../common/unknown-values';
// db and harnesses/index keep CommonJS module.exports objects, so they are typed
// with what this worker hands on.

/** The two members of db this worker hands on by themselves: neither reads `this`. */
interface Settings {
  getSetting: (key: string) => unknown;
  setSetting: (key: string, value: unknown) => void;
}
type CachedDb = Parameters<typeof init>[0]['db'];
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it opens the database as it loads, and exports through module.exports, which has no type for an import
const db = require('../main/db') as Omit<CachedDb, keyof Settings> & Settings & ScanDb & { database: Database.Database };
// eslint-disable-next-line @typescript-eslint/no-require-imports -- it exports through module.exports, which has no type for an import
const { getHarness } = require('../main/harnesses') as { getHarness: (harnessId?: string | null) => Harness & Parameters<typeof refreshHarnessTitles>[0] };

/** How long the actions are read before the other jobs may go. */
const ACTIVITY_TURN_MS = 1500;

interface IndexSessionsData {
  projectsDir: string;
  /** How often the worker says it is alive; a test makes it short. */
  heartbeatMs?: number;
}

interface IndexRequest {
  harnessId?: string;
  folders?: string[];
  force?: boolean;
  pauseMs?: number;
  /** Read the actions in the transcripts for a while: of what the passes before found, or of everything. */
  activity?: 'found' | 'all';
  /** Work on the database itself. */
  maintain?: MaintenanceJob;
}

if (!threads.parentPort) throw new Error('index-sessions must run in a worker thread');
const port = threads.parentPort;
const isIndexData = (value: unknown): value is IndexSessionsData => isRecord(value);

// What the indexer started the thread with (session-indexer.ts). Node declares it as anything.
const data = narrowed(Reflect.get(threads, 'workerData'), isIndexData, 'what the indexing worker is started with');

// The indexer ends a worker that has said nothing for minutes. While a long job runs between its progress messages,
// this tells the indexer that the worker's event loop still turns; a hang, in a read that never ends, stops it.
setInterval(() => port.postMessage({ type: 'alive' }), data.heartbeatMs ?? 15_000).unref();

// The accounts are read from the database at each pass: one may be added while the app runs.
const accounts = createClaudeAccounts({ getSetting: db.getSetting, setSetting: db.setSetting, defaultProjectsDir: data.projectsDir });

init({ PROJECTS_DIR: data.projectsDir, claudeRoots: () => accounts.projectsRoots().map(({ root }) => root), activeSessions: new Map(), getMainWindow: () => null, log: console, db: keepingPullRequests(db, new SessionPullRequests(db.database)) });

// The actions of the agents (activity/scan.ts), read a turn at a time between the passes over the sessions.
const activity = new ActivityScan({ store: new ActivityStore(db.database), db, getHarness, log: console });

/** Does what a request asks and posts how it went: it never rejects for what the work throws. */
async function answer(args: IndexRequest): Promise<void> {
  try {
    let result: object;
    if (args.harnessId) {
      result = { count: 0, changed: !!refreshHarnessTitles(getHarness(args.harnessId)) };
    } else if (args.maintain) {
      result = { count: 0, changed: false, maintained: await maintain(db.database, args.maintain) };
    } else if (args.activity) {
      if (args.activity === 'all') activity.note();
      result = { count: 0, changed: false, activity: await activity.work(ACTIVITY_TURN_MS) };
    } else {
      let lastProgress = 0;
      result = await indexFoldersInWorker({
        ...args,
        progress: ({ text }) => {
          if (Date.now() - lastProgress < 250) return;
          lastProgress = Date.now();
          port.postMessage({ type: 'progress', text });
        },
      });
      activity.note(args.folders);
    }
    port.postMessage({ type: 'done', ...result });
  } catch (err) {
    port.postMessage({ type: 'done', error: fieldsOf(err).stack || messageOf(err) });
  }
}

port.on('message', (args: IndexRequest) => void answer(args));
