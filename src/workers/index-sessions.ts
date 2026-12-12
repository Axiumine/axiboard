// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { parentPort, workerData } from 'worker_threads';
// Required in the original order (db first: it opens the database when loaded).
// db and harnesses/index keep CommonJS module.exports objects, so they are typed
// with what this worker hands on.
type SessionCache = typeof import('../main/session-cache');
const db = require('../main/db') as Parameters<SessionCache['init']>[0]['db'];
const cache = require('../main/session-cache') as SessionCache;
const { createClaudeAccounts } = require('../main/claude-accounts') as typeof import('../main/claude-accounts');
const { getHarness } = require('../main/harnesses') as { getHarness(harnessId?: string): Parameters<SessionCache['refreshHarnessTitles']>[0] };

interface IndexSessionsData {
  projectsDir: string;
}

interface IndexRequest {
  harnessId?: string;
  folders?: string[];
  force?: boolean;
  pauseMs?: number;
}

if (!parentPort) throw new Error('index-sessions must run in a worker thread');
const port = parentPort;
const data: IndexSessionsData = workerData;

// The accounts are read from the database at each pass: one may be added while the app runs.
const accounts = createClaudeAccounts({ getSetting: db.getSetting, setSetting: db.setSetting, defaultProjectsDir: data.projectsDir });

cache.init({ PROJECTS_DIR: data.projectsDir, claudeRoots: () => accounts.projectsRoots().map(({ root }) => root), activeSessions: new Map(),
  getMainWindow: () => null, log: console, db });

port.on('message', async (args: IndexRequest) => {
  try {
    let result;
    if (args.harnessId) {
      result = { count: 0, changed: !!cache.refreshHarnessTitles(getHarness(args.harnessId)) };
    } else {
      let lastProgress = 0;
      result = await cache.indexFoldersInWorker({ ...args, progress: ({ text }) => {
        if (Date.now() - lastProgress < 250) return;
        lastProgress = Date.now();
        port.postMessage({ type: 'progress', text });
      } });
    }
    port.postMessage({ type: 'done', ...result });
  } catch (err) {
    port.postMessage({ type: 'done', error: (err as Error).stack || (err as Error).message });
  }
});
