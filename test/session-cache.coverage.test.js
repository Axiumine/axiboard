// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The workers of src/main/session-cache.ts: the transcripts a large pass reads on a worker (a folder that fails, an answer
// that cannot be applied, a worker that fails or exits badly) and the scan of all the projects (progress, failure, the
// results written, a worker that stops). The worker is a stand-in that says what a test tells it to.
const fs = require('fs');
const os = require('os');
const path = require('path');

// Nothing of these tests may reach the real home, Codex or OpenCode: the cache reads all three when it lists CLIs.
const SANDBOX = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-session-cache-cov-'));
process.env.HOME = SANDBOX;
process.env.CODEX_HOME = path.join(SANDBOX, 'no-codex');
process.env.OPENCODE_DB = path.join(SANDBOX, 'no-opencode.db');
delete process.env.XDG_DATA_HOME;
delete process.env.CLAUDE_CONFIG_DIR;

const srcPaths = require('../testing/paths');
require('../testing/compiler-worker'); // before the fake Worker of these tests
const test = require('node:test');
const assert = require('node:assert/strict');
const { EventEmitter } = require('node:events');
const workerThreads = require('node:worker_threads');

const sessionCache = require(srcPaths.file('session-cache'));

test.after(() => fs.rmSync(SANDBOX, { recursive: true, force: true }));

/** Worker threads that are objects: each is in `made`, and a test says what it does. */
function fakeWorkers(t) {
  const made = [];
  class FakeWorker extends EventEmitter {
    constructor(file, options) {
      super();
      Object.assign(this, { file, options });
      made.push(this);
    }
  }
  const real = workerThreads.Worker;
  workerThreads.Worker = FakeWorker;
  t.after(() => {
    workerThreads.Worker = real;
  });
  return made;
}

/** The database calls of the cache, over rows kept in memory. */
function makeDb(metas = new Map()) {
  const rows = new Map();
  const calls = { settings: [], folderMeta: [], deletedFolders: [], searchEntries: [], names: [] };
  const none = () => {};
  const db = {
    getCachedByFolder: (folder) => [...rows.values()].filter((row) => row.folder === folder),
    getCachedSession: (id) => rows.get(id) || null,
    upsertCachedSessions(sessions) {
      for (const s of sessions) rows.set(s.sessionId, { ...s });
    },
    deleteCachedSession: (id) => rows.delete(id),
    getAllFolderMeta: () => new Map(),
    getAllMeta: () => new Map(),
    getAllCached: () => [...rows.values()],
    getSetting: () => ({}),
    setSetting: (key, value) => calls.settings.push([key, value]),
    getMeta: (id) => metas.get(id) || null,
    setFolderMeta: (...args) => calls.folderMeta.push(args),
    deleteCachedFolder: (folder) => calls.deletedFolders.push(folder),
    deleteSearchFolder: none,
    deleteSearchSession: none,
    upsertSearchEntries: (entries) => calls.searchEntries.push(...entries),
    setName: (id, name) => calls.names.push([id, name]),
  };
  return { db, rows, calls };
}

function start(t, { inlineReadLimitBytes, files = {}, metas } = {}) {
  const dir = fs.mkdtempSync(path.join(SANDBOX, 'projects-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  for (const [name, text] of Object.entries(files)) {
    fs.mkdirSync(path.dirname(path.join(dir, name)), { recursive: true });
    fs.writeFileSync(path.join(dir, name), text);
  }
  const made = makeDb(metas);
  const logged = [];
  sessionCache.init({
    PROJECTS_DIR: dir,
    activeSessions: new Map(),
    log: { info: (...a) => logged.push(a.join(' ')), error: (...a) => logged.push(a.join(' ')) },
    db: made.db,
    inlineReadLimitBytes,
  });
  return { ...made, logged, dir };
}

const transcript = (cwd) => `${JSON.stringify({ type: 'user', cwd, timestamp: '2026-06-01T00:00:00.000Z', message: { role: 'user', content: 'hello' } })}\n`;

test('a pass over the limit reads on a worker: a folder that fails, an answer that cannot be applied, then done', async (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args.map(String).join(' ')));
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const made = fakeWorkers(t);
  const { rows } = start(t, { inlineReadLimitBytes: 0, files: { 'one/a.jsonl': transcript('/work/one'), 'two/b.jsonl': transcript('/work/two') } });
  const pending = sessionCache.reconcileCacheFromFilesystem();
  assert.equal(made.length, 1);
  assert.equal(made[0].options.workerData.plans.length, 2);
  const [first, second] = made[0].options.workerData.plans.map((plan) => plan.folder);
  assert.ok(first && second);
  made[0].emit('message', { type: 'status' });
  made[0].emit('message', { type: 'folder', index: 0, error: 'it could not be read', sessions: [] });
  made[0].emit('message', { type: 'folder', index: 1, sessions: null });
  made[0].emit('message', { type: 'done' });
  made[0].emit('exit', 0);
  await pending;
  assert.equal(rows.size, 0);
  assert.ok(errors.some((line) => line.includes('Error reconciling folder') && line.includes('it could not be read')));
  assert.ok(errors.some((line) => line.includes('Error reconciling folder') && line.includes(second)));
  t.mock.timers.tick(5000);
});

test('a worker that fails, or exits with a code, ends the pass with the reason, and later passes read on this thread', async (t) => {
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args.map(String).join(' ')));
  const made = fakeWorkers(t);
  const { rows, logged } = start(t, { inlineReadLimitBytes: 0, files: { 'one/a.jsonl': transcript('/work/one') } });
  const pending = sessionCache.reconcileCacheFromFilesystem();
  made[0].emit('error', new Error('out of memory'));
  made[0].emit('exit', 1);
  await pending;
  assert.ok(errors.some((line) => line.includes('Background session read failed:') && line.includes('out of memory')));
  assert.ok(logged.some((line) => line.includes('Reading sessions failed: out of memory')));
  assert.equal(sessionCache.reconcileCacheFromFilesystem(), null, 'after a failure the reads are inline, whatever the limit');
  assert.equal(rows.size, 1);
  assert.equal(made.length, 1);

  const other = fakeWorkers(t);
  start(t, { inlineReadLimitBytes: 0, files: { 'two/b.jsonl': transcript('/work/two') } });
  const second = sessionCache.reconcileCacheFromFilesystem();
  other[0].emit('exit', 3);
  await second;
  assert.ok(errors.some((line) => line.includes('worker exited with code 3')));
});

test('the scan of all the projects tells its progress, and writes what the worker found', async (t) => {
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const made = fakeWorkers(t);
  const { rows, calls, logged } = start(t, { metas: new Map([['s2', { name: 'Renamed' }]]) });
  sessionCache.populateCacheViaWorker();
  sessionCache.populateCacheViaWorker();
  assert.equal(made.length, 1, 'one scan at a time');
  assert.match(made[0].options.workerData.projectsDir, /projects-/);
  made[0].emit('message', { type: 'progress', text: 'Scanning one' });
  made[0].emit('message', {
    ok: true,
    results: [
      {
        folder: 'one',
        projectPath: '/work/one',
        indexMtimeMs: 5,
        sessions: [
          { sessionId: 's1', folder: 'one', projectPath: '/work/one', customTitle: 'Mine', aiTitle: 'AI', summary: 'First', textContent: 'text', modified: '2026-06-01T00:00:00.000Z' },
          { sessionId: 's2', folder: 'one', projectPath: '/work/one', customTitle: null, aiTitle: null, summary: 'Second', textContent: '', modified: '2026-06-01T00:00:00.000Z' },
          { sessionId: 's3', folder: 'one', projectPath: '/work/one', customTitle: null, aiTitle: 'Only AI', summary: 'Third', textContent: '', modified: '2026-06-01T00:00:00.000Z' },
          { sessionId: 's4', folder: 'one', projectPath: '/work/one', customTitle: null, aiTitle: null, summary: 'Fourth', textContent: '', modified: '2026-06-01T00:00:00.000Z' },
        ],
      },
      { folder: 'empty', projectPath: '/work/empty', indexMtimeMs: 6, sessions: [] },
    ],
  });
  assert.deepEqual([...rows.keys()].sort(), ['s1', 's2', 's3', 's4']);
  assert.deepEqual(calls.names, [['s1', 'Mine']]);
  assert.deepEqual(
    calls.searchEntries.map((entry) => [entry.id, entry.title]),
    [
      ['s1', 'Mine First'],
      ['s2', 'Renamed Second'],
      ['s3', 'Only AI Third'],
      ['s4', 'Fourth'],
    ],
  );
  assert.deepEqual(calls.deletedFolders, ['one', 'empty']);
  assert.deepEqual(
    calls.folderMeta.map((args) => args.slice(0, 3)),
    [
      ['one', '/work/one', 5],
      ['empty', '/work/empty', 6],
    ],
  );
  assert.ok(logged.some((line) => line.includes('Indexed 4 sessions across 2 projects')));
  made[0].emit('exit', 0);
  t.mock.timers.tick(5000);
  assert.ok(logged.some((line) => line.includes('(active) Scanning one')));
});

test('a scan that fails, a worker that errors and one that exits badly each end the scan, and the next one can start', async (t) => {
  const made = fakeWorkers(t);
  const errors = [];
  t.mock.method(console, 'error', (...args) => errors.push(args.map(String).join(' ')));
  const { logged } = start(t);
  sessionCache.populateCacheViaWorker();
  made[0].emit('message', { ok: false, error: 'EACCES' });
  assert.ok(errors.some((line) => line.includes('Worker scan error:')));
  assert.ok(logged.some((line) => line.includes('Scan failed: EACCES')));

  sessionCache.populateCacheViaWorker();
  assert.equal(made.length, 2);
  made[1].emit('error', new Error('worker crashed'));
  assert.ok(logged.some((line) => line.includes('Worker error: worker crashed')));

  sessionCache.populateCacheViaWorker();
  assert.equal(made.length, 3);
  made[2].emit('exit', 139);
  assert.ok(logged.some((line) => line.includes('Scan worker exited unexpectedly')));

  sessionCache.populateCacheViaWorker();
  assert.equal(made.length, 4);
  made[3].emit('exit', 0);
  sessionCache.populateCacheViaWorker();
  assert.equal(made.length, 5, 'a worker that exits at 0 frees the scan too');
  made[4].emit('exit', 0);
  made[4].emit('exit', 1);
});

test('a refresh of a folder whose transcript has a title the user gave writes it as the name of the session', (t) => {
  const named = `${transcript('/work/one')}${JSON.stringify({ type: 'custom-title', customTitle: 'My title', sessionId: 'a' })}\n`;
  const { rows, calls } = start(t, { files: { 'one/a.jsonl': named } });
  sessionCache.refreshFolder('one');
  assert.deepEqual([...rows.keys()], ['a']);
  assert.deepEqual(calls.names, [['a', 'My title']]);
});

test('a pass over a projects folder that is gone indexes nothing and does not fail', (t) => {
  const { rows, dir } = start(t, { files: { 'one/a.jsonl': transcript('/work/one') } });
  fs.rmSync(dir, { recursive: true, force: true });
  assert.equal(sessionCache.reconcileCacheFromFilesystem(), null);
  assert.equal(rows.size, 0);
});
