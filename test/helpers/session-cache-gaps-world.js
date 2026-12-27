// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What session-cache-gaps.test.js and session-cache-gaps-indexing.test.js share.

const fs = require('fs');
const os = require('os');
const path = require('path');

// Nothing of these tests may reach the real home, Codex or OpenCode: the cache reads all three when it lists CLIs.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-session-gaps-'));
process.env.HOME = SANDBOX;
process.env.CODEX_HOME = path.join(SANDBOX, 'no-codex');
process.env.OPENCODE_DB = path.join(SANDBOX, 'no-opencode.db');
delete process.env.XDG_DATA_HOME;
delete process.env.CLAUDE_CONFIG_DIR;

const srcPaths = require('../../testing/paths');
const test = require('node:test');

const sessionCache = require(srcPaths.file('session-cache'));
const harnesses = require(srcPaths.file('harnesses'));

const claude = harnesses.getHarness('claude');
const { init, initializeHiddenProjectTimestamps, refreshHarnessTitles, refreshFolder, reconcileCacheFromFilesystem, populateCacheViaWorker, buildProjectsFromCache, indexFoldersInWorker, notifyRendererProjectsChanged, sendStatus } = sessionCache;

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

const HIDDEN = '/work/hidden';

/** A projects folder of its own, with `files` ({ 'folder/name.jsonl': text }) in it. */
function projectsDir(t, files = {}) {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'projects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  return dir;
}

const transcript = (cwd, timestamp) => JSON.stringify({ type: 'user', cwd, timestamp, message: { role: 'user', content: 'hello' } }) + '\n';

/** Replace `names` of `object` for the rest of the test. */
function patch(t, object, replacements) {
  for (const [name, value] of Object.entries(replacements)) {
    const original = object[name];
    object[name] = value;
    t.after(() => {
      object[name] = original;
    });
  }
}

/** The database calls of the cache over rows kept in memory, and what it was told. */
function makeDb(state = {}) {
  const rows = new Map();
  const calls = { settings: [], folderMeta: [], titles: [], searchTitles: [], deleted: [] };
  const none = () => {};
  const db = {
    getCachedByFolder: (folder) => [...rows.values()].filter((row) => row.folder === folder),
    getCachedSession: (id) => rows.get(id) || null,
    upsertCachedSessions(sessions) {
      for (const s of sessions) rows.set(s.sessionId, { ...s });
    },
    deleteCachedSession(id) {
      calls.deleted.push(id);
      rows.delete(id);
    },
    getAllFolderMeta: () => state.folderMeta || new Map(),
    getAllMeta: () => state.meta || new Map(),
    getAllCached: () => state.cached || [...rows.values()],
    getSetting: (key) => (key === 'global' ? state.global : {}),
    setSetting: (key, value) => calls.settings.push([key, value]),
    getMeta: (id) => (state.meta || new Map()).get(id) || null,
    setFolderMeta: (...args) => calls.folderMeta.push(args),
    updateCachedAiTitle: (id, title) => {
      calls.titles.push([id, title]);
      return 1;
    },
    updateSearchTitle: (id, type, text) => calls.searchTitles.push([id, text]),
    deleteCachedFolder: none,
    deleteSearchFolder: none,
    deleteSearchSession: none,
    upsertSearchEntries: none,
    setName: none,
    ...state.db,
  };
  return { db, rows, calls };
}

function start(dir, { db, ...rest }, ctx = {}) {
  const logged = [];
  init({ PROJECTS_DIR: dir, activeSessions: new Map(), log: { info: (...a) => logged.push(a.join(' ')), error: (...a) => logged.push(a.join(' ')) }, db, ...ctx });
  return { logged, ...rest };
}

// --- The project list ---

const ROWS = [
  { sessionId: 's1', projectPath: '/work/alpha', runtime: null, aiTitle: 'AI', modified: '2026-01-05T00:00:00.000Z' },
  { sessionId: 's2', projectPath: '/work/alpha', runtime: 'claude', slug: 'slug', modified: '2026-01-04T00:00:00.000Z' },
  { sessionId: 's3', projectPath: '/work/alpha', runtime: 'claude', modified: '2026-01-03T00:00:00.000Z' },
  { sessionId: 's4', projectPath: null, modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's5', projectPath: HIDDEN, modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's6', projectPath: '/work/gamma', runtime: 'codex', modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's7', projectPath: '/work/beta', runtime: 'claude', modified: '2026-01-01T00:00:00.000Z' },
].map((row) => ({ summary: 'Summary', firstPrompt: 'Prompt', created: row.modified, messageCount: 2, ...row }));

const ALL_META = new Map([
  ['s1', { name: 'Named', starred: 1, starTint: 'red', pinRank: 2, projectId: 'pr', trackId: 'tr', formerTrackName: 'old', scheduleId: 'sc', scheduledAt: 123, launchedBy: 'boss', squadName: 'squad' }],
  ['s2', { starred: 1, launchedBy: 'client:c1' }],
  ['s7', { launchedBy: 'user:phone' }],
  ['s3', { archived: 1 }],
  ['term4', { name: 'Shell', starred: 1, starTint: 'blue', pinRank: 1 }],
  ['live4', { archived: 1 }],
  ['live5', { projectId: 'meta-project', trackId: 'meta-track', launchedBy: 'client:c1' }],
]);

const open = (fields) => ({ _openedAt: Date.parse('2026-02-01T00:00:00.000Z'), ...fields });

function activeSessions() {
  const live5 = open({ projectPath: '/work/zeta', _cliTitle: 'CLI title' });
  return new Map([
    ['gone', open({ exited: true, projectPath: '/work/zeta' })],
    ['term1', open({ isPlainTerminal: true })],
    ['term2', open({ isPlainTerminal: true, projectPath: HIDDEN })],
    ['term3', open({ isPlainTerminal: true, projectPath: '/work/epsilon', projectId: 'tp', trackId: 'tt', formerTrackName: 'tf' })],
    ['term4', open({ isPlainTerminal: true, projectPath: '/work/alpha' })],
    ['live1', open({ projectPath: '/work/alpha', realSessionId: 's1' })],
    ['live2', open({})],
    ['live3', open({ projectPath: HIDDEN })],
    ['live4', open({ projectPath: '/work/eta' })],
    ['live5', live5],
    ['live5-again', live5],
    ['live7', open({ projectPath: '/work/theta', runtime: 'codex', projectId: 'sp', trackId: 'st' })],
  ]);
}

const sessionsOf = (projects, projectPath) => projects.find((project) => project.projectPath === projectPath).sessions;

module.exports = {
  SANDBOX,
  harnesses,
  claude,
  refreshFolder,
  initializeHiddenProjectTimestamps,
  refreshHarnessTitles,
  reconcileCacheFromFilesystem,
  populateCacheViaWorker,
  buildProjectsFromCache,
  sendStatus,
  notifyRendererProjectsChanged,
  indexFoldersInWorker,
  HIDDEN,
  projectsDir,
  transcript,
  patch,
  makeDb,
  start,
  ROWS,
  ALL_META,
  activeSessions,
  sessionsOf,
};
