// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What activity-scan.test.js and activity-scan-clis.test.js share.

const { beforeEach, afterEach } = require('node:test');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');
const { activityDb, plain } = require('../../testing/activity-rig');
const paths = require('../../testing/paths');

const { ActivityScan } = require(paths.file('src/main/activity/scan'));

let dir;
let app;
beforeEach(() => {
  dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'activity-scan-')));
  app = path.join(dir, 'app');
  fs.mkdirSync(app);
});
afterEach(() => {
  fs.rmSync(dir, { recursive: true, force: true });
});

const T = (n = 0) => `2026-12-01T10:00:${String(n).padStart(2, '0')}.000Z`;
const write = (file, lines) => {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, lines.map((line) => `${typeof line === 'string' ? line : JSON.stringify(line)}\n`).join(''));
  return file;
};
const append = (file, text) => fs.appendFileSync(file, text);
const callLine = (id, n, command = 'ls') => ({ type: 'assistant', timestamp: T(n), message: { content: [{ type: 'tool_use', id, name: 'Bash', input: { command } }] } });

const sessionRow = (file, extra = {}) => ({ sessionId: 's1', folder: 'proj', projectPath: app, runtime: 'claude', sessionFile: file, aiTitle: 'A title', summary: null, ...extra });

/** The fake harnesses of the CLIs, and what the worker has: a store, the lists of sessions, the projects. */
function world({ rows = [], projects = [{ id: 'p1', root: app }], meta = new Map(), harnesses = {}, timing = {} } = {}) {
  const { database, store } = activityDb();
  const errors = [];
  const rested = [];
  const claude = { id: 'claude', available: () => true, transcriptPath: (row) => row.sessionFile };
  const codex = { id: 'codex', available: () => false, transcriptPath: (row) => row.sessionFile, listFolders: () => [], folderPath: (name) => name, listTranscripts: () => [], sessionIdFromPath: () => null };
  const known = { claude, codex, ...harnesses };
  const state = { rows };
  const scan = new ActivityScan({
    store,
    getHarness: (id) => known[id ?? 'claude'] ?? claude,
    log: { error: (...args) => errors.push(args) },
    db: { listProjects: () => projects, getAllMeta: () => meta, getAllCached: () => state.rows },
    rest: async (ms) => {
      rested.push(ms);
    },
    ...timing,
  });
  const count = (table) => plain(database.prepare(`SELECT * FROM ${table}`).all());
  return { scan, store, database, errors, rested, state, count };
}

const actionsOf = (count) => count('activity_actions').map(({ sessionId, agent, tool, target, state }) => [sessionId, agent, tool, target, state]);

/** A transcript of more than one part: a call, nine megabytes of other lines, and a call. */
function bigTranscript(file, middle) {
  const filler = JSON.stringify({ type: 'user', timestamp: T(1), message: { content: 'x'.repeat(1000) } });
  const lines = [callLine('first', 1, 'in the first part'), ...Array.from({ length: Math.ceil((9 * 1024 * 1024) / (filler.length + 1)) }, () => filler)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, `${lines.map((line) => (typeof line === 'string' ? line : JSON.stringify(line))).join('\n')}\n${middle ?? ''}${JSON.stringify(callLine('last', 2, 'in the second part'))}\n`);
}

/** What the test that runs now was given: each test file reads it in a beforeEach of its own, after the one above. */
const current = () => ({ dir, app });

module.exports = { ActivityScan, T, write, append, callLine, sessionRow, world, actionsOf, bigTranscript, current };
