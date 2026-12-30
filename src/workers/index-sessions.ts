// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import * as threads from 'worker_threads';
import type Database from 'better-sqlite3';
import { ActivityScan, type ScanDb } from '../main/activity/scan';
import { ActivityStore } from '../main/activity/store';
import type { Harness } from '../main/harnesses/types';
import { maintain, type MaintenanceJob } from '../main/maintenance/jobs';
import { keepingPullRequests, SessionPullRequests } from '../main/session-pull-requests';
import { fieldsOf, messageOf } from '../common/unknown-values';
// Required in the original order (db first: it opens the database when loaded).
// db and harnesses/index keep CommonJS module.exports objects, so they are typed
// with what this worker hands on.
type SessionCache = typeof import('../main/session-cache');
const db = require('../main/db') as Parameters<SessionCache['init']>[0]['db'] & ScanDb & { database: Database.Database };
const { init, indexFoldersInWorker, refreshHarnessTitles } = require('../main/session-cache') as SessionCache;
const { createClaudeAccounts } = require('../main/claude-accounts') as typeof import('../main/claude-accounts');
const { getHarness } = require('../main/harnesses') as { getHarness(harnessId?: string | null): Harness & Parameters<SessionCache['refreshHarnessTitles']>[0] };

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
// What the indexer started the thread with (session-indexer.ts). Node declares it as anything.
const data: IndexSessionsData = Reflect.get(threads, 'workerData');

// The indexer ends a worker that has said nothing for minutes. While a long job runs between its progress messages,
// this tells the indexer that the worker's event loop still turns; a hang, in a read that never ends, stops it.
setInterval(() => port.postMessage({ type: 'alive' }), data.heartbeatMs ?? 15_000).unref();

// The accounts are read from the database at each pass: one may be added while the app runs.
const accounts = createClaudeAccounts({ getSetting: db.getSetting, setSetting: db.setSetting, defaultProjectsDir: data.projectsDir });

init({ PROJECTS_DIR: data.projectsDir, claudeRoots: () => accounts.projectsRoots().map(({ root }) => root), activeSessions: new Map(), getMainWindow: () => null, log: console, db: keepingPullRequests(db, new SessionPullRequests(db.database)) });

// The actions of the agents (activity/scan.ts), read a turn at a time between the passes over the sessions.
const activity = new ActivityScan({ store: new ActivityStore(db.database), db, getHarness, log: console });

port.on('message', async (args: IndexRequest) => {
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
});
