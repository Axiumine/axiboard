// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-cache.ts where test/reconcile-cache.test.js and
// test/session-cache-same-tick.test.js do not go: the hidden projects that
// come back, the titles other CLIs keep, a transcript that cannot be read or
// stat'ed, the project list built from the cache, the work handed to an
// indexer and the folders the indexing worker reads.
const fs = require('fs');
const path = require('path');
const {
  projectsDir,
  transcript,
  HIDDEN,
  makeDb,
  start,
  claude,
  refreshFolder,
  initializeHiddenProjectTimestamps,
  SANDBOX,
  refreshHarnessTitles,
  reconcileCacheFromFilesystem,
  populateCacheViaWorker,
  buildProjectsFromCache,
  sendStatus,
  notifyRendererProjectsChanged,
  patch,
  ROWS,
  ALL_META,
  activeSessions,
  sessionsOf,
} = require('./helpers/session-cache-gaps-world');
const test = require('node:test');
const assert = require('node:assert/strict');

// --- The hidden projects ---

test('initializeHiddenProjectTimestamps dates a hidden project that has no time and drops the times of the ones shown again', (t) => {
  const state = { global: { hiddenProjects: [HIDDEN, '/work/other'], hiddenProjectTimestamps: { [HIDDEN]: 5, '/work/shown': 9 } } };
  const { db, calls } = makeDb(state);
  start(projectsDir(t), { db });
  initializeHiddenProjectTimestamps(100);
  assert.deepEqual(calls.settings[0][1].hiddenProjectTimestamps, { [HIDDEN]: 5, '/work/other': 100 });
  state.global = { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: { [HIDDEN]: 7 } };
  initializeHiddenProjectTimestamps(100);
  assert.equal(calls.settings.length, 1, 'nothing to change, nothing written');
});

test('initializeHiddenProjectTimestamps starts from nothing when the setting is missing or of the wrong kind', (t) => {
  const state = { global: null };
  const { db, calls } = makeDb(state);
  start(projectsDir(t), { db });
  initializeHiddenProjectTimestamps(100);
  state.global = { hiddenProjects: 'all of them', hiddenProjectTimestamps: ['not', 'a', 'map'] };
  initializeHiddenProjectTimestamps(100);
  assert.equal(calls.settings.length, 0);
  state.global = { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: ['not', 'a', 'map'] };
  initializeHiddenProjectTimestamps(100);
  assert.deepEqual(calls.settings[0][1].hiddenProjectTimestamps, { [HIDDEN]: 100 });
});

/** A refresh of a folder whose one transcript was written by a session of the hidden project. */
function refreshHidden(t, { global, db: extra, readSession }) {
  const dir = projectsDir(t, { 'hid/new.jsonl': transcript(HIDDEN, '2026-06-01T00:00:00.000Z') });
  const state = { global, db: extra };
  const made = makeDb(state);
  const ctx = start(dir, made);
  const read = claude.readSessionFile;
  if (readSession)
    claude.readSessionFile = (...args) => {
      const session = read(...args);
      return session && readSession(session);
    };
  try {
    refreshFolder('hid');
  } finally {
    claude.readSessionFile = read;
  }
  return { ...made, ...ctx };
}

const SINCE = Date.parse('2026-01-01T00:00:00.000Z');

test('a hidden project comes back when a transcript made after it was hidden is read, in a transaction when the database has them', (t) => {
  const global = { hiddenProjects: [HIDDEN, '/work/other'], hiddenProjectTimestamps: { [HIDDEN]: SINCE, '/work/other': SINCE } };
  let transactions = 0;
  const { calls, logged } = refreshHidden(t, {
    global,
    db: {
      withImmediateTransaction: (fn) => {
        transactions += 1;
        return fn();
      },
    },
  });
  assert.equal(transactions, 2, 'the sessions are written and the hidden projects looked at, each in one');
  assert.deepEqual(calls.settings[0][1].hiddenProjects, ['/work/other']);
  assert.deepEqual(calls.settings[0][1].hiddenProjectTimestamps, { '/work/other': SINCE });
  assert.ok(logged.some((line) => line.includes(`restored hidden project after new session: ${HIDDEN}`)));
});

test('a project hidden after its transcript was made stays hidden, and a read of other projects asks nothing of the database', (t) => {
  const later = Date.parse('2999-01-01T00:00:00.000Z');
  const hiddenLater = refreshHidden(t, { global: { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: { [HIDDEN]: later } } });
  assert.deepEqual(hiddenLater.calls.settings, []);
  let transactions = 0;
  const other = refreshHidden(t, {
    global: { hiddenProjects: ['/work/other'] },
    db: {
      withImmediateTransaction: (fn) => {
        transactions += 1;
        return fn();
      },
    },
  });
  assert.equal(transactions, 1, 'only the write of the sessions');
  assert.deepEqual(other.calls.settings, []);
});

test('a hidden project without a usable time, a missing setting or no hidden project is left as it is', (t) => {
  for (const global of [{ hiddenProjects: [HIDDEN] }, { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: { [HIDDEN]: 'never' } }, {}, null, { hiddenProjects: ['/work/other'] }]) {
    const { calls } = refreshHidden(t, { global });
    assert.deepEqual(calls.settings, []);
  }
  const db = { withImmediateTransaction: (fn) => fn() };
  assert.deepEqual(refreshHidden(t, { global: {}, db }).calls.settings, []);
  assert.deepEqual(refreshHidden(t, { global: null, db }).calls.settings, [], 'with no setting at all too');
});

test('a transcript with no file to stat and no date of its own does not bring a hidden project back', (t) => {
  const global = { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: { [HIDDEN]: SINCE } };
  const readSession = (session) => ({ ...session, sessionFile: path.join(SANDBOX, 'gone.jsonl'), created: 'not a date' });
  assert.deepEqual(refreshHidden(t, { global, readSession }).calls.settings, []);
  const gone = (session) => ({ ...session, sessionFile: path.join(SANDBOX, 'gone.jsonl') });
  assert.equal(refreshHidden(t, { global, readSession: gone }).calls.settings.length, 1, 'its own date is enough');
});

// --- The titles other CLIs keep ---

const CACHED = [
  { sessionId: 's1', runtime: null, aiTitle: null, summary: 'First' },
  { sessionId: 's2', runtime: 'claude', aiTitle: 'Same', summary: '' },
  { sessionId: 's3', runtime: 'codex', aiTitle: null, summary: 'Other CLI' },
  { sessionId: 's4', runtime: 'claude', aiTitle: 'Old', summary: 'Fourth' },
];

test('refreshHarnessTitles writes the titles that changed, in the search too, under the name the user gave', (t) => {
  const meta = new Map([['s4', { name: 'Given name' }]]);
  const { db, calls } = makeDb({ cached: CACHED, meta });
  start(projectsDir(t), { db });
  const titles = new Map([
    ['s1', 'New title'],
    ['s2', 'Same'],
  ]);
  assert.equal(refreshHarnessTitles({ id: 'claude', readSessionTitles: () => titles }), 2);
  assert.deepEqual(calls.titles, [
    ['s1', 'New title'],
    ['s4', null],
  ]);
  assert.deepEqual(calls.searchTitles, [
    ['s1', 'New title First'],
    ['s4', 'Given name Fourth'],
  ]);
});

test('refreshHarnessTitles keeps what it has when the CLI has no titles, they cannot be read, or the cache cannot take them', (t) => {
  const { db, calls } = makeDb({ cached: CACHED });
  start(projectsDir(t), { db });
  assert.equal(refreshHarnessTitles({ id: 'claude' }), 0);
  assert.equal(refreshHarnessTitles({ id: 'claude', readSessionTitles: () => null }), 0);
  const bare = makeDb({ cached: CACHED, db: { updateCachedAiTitle: undefined } });
  start(projectsDir(t), bare);
  assert.equal(refreshHarnessTitles({ id: 'claude', readSessionTitles: () => new Map() }), 0);
  assert.deepEqual(calls.titles, []);
});

test('refreshHarnessTitles writes a title without searching it when the cache cannot, and names a row from its summary alone', (t) => {
  const { db, calls } = makeDb({ cached: [{ sessionId: 's5', runtime: 'claude', aiTitle: 'Old', summary: 'Fifth' }], db: { updateSearchTitle: undefined } });
  start(projectsDir(t), { db });
  assert.equal(refreshHarnessTitles({ id: 'claude', readSessionTitles: () => new Map([['s5', 'Fresh']]) }), 1);
  assert.deepEqual(calls.titles, [['s5', 'Fresh']]);
  const rows = makeDb({ cached: [{ sessionId: 's6', runtime: 'claude', aiTitle: 'Old', summary: '' }] });
  start(projectsDir(t), rows);
  refreshHarnessTitles({ id: 'claude', readSessionTitles: () => new Map() });
  assert.deepEqual(rows.calls.searchTitles, [['s6', '']]);
});

// --- Work handed to an indexer ---

test('with an indexer, the folders, the pass over all of them, the scan and the titles are its work', (t) => {
  const told = [];
  const indexer = Object.fromEntries(
    ['titles', 'folder', 'reconcile', 'populate'].map((name) => [
      name,
      (...args) => {
        told.push([name, ...args]);
        return name;
      },
    ]),
  );
  const meta = new Map([
    ['alpha', { projectPath: '/work/alpha' }],
    ['opencode/x', { projectPath: '/work/ignored' }],
    ['bare', {}],
    ['seen', { projectPath: HIDDEN }],
  ]);
  const { db } = makeDb({ folderMeta: meta, global: { hiddenProjects: [HIDDEN] } });
  start(projectsDir(t), { db }, { indexer });
  assert.equal(refreshFolder('alpha'), 'folder');
  assert.equal(reconcileCacheFromFilesystem(), 'reconcile');
  assert.equal(populateCacheViaWorker(), 'populate');
  assert.equal(refreshHarnessTitles({ id: 'codex' }), 0);
  assert.deepEqual(told, [['folder', 'alpha'], ['reconcile'], ['populate'], ['titles', 'codex']]);
  assert.deepEqual(
    buildProjectsFromCache().map((project) => project.projectPath),
    ['/work/alpha'],
  );
});

test('the status of the cache is told to the log and to whoever listens', (t) => {
  const { db } = makeDb();
  const { logged } = start(projectsDir(t), { db });
  sendStatus('Reading', 'active');
  sendStatus('Plain');
  sendStatus('');
  notifyRendererProjectsChanged();
  notifyRendererProjectsChanged('sessions');
  assert.deepEqual(logged, ['[status] (active) Reading', '[status] (info) Plain']);
});

// --- A folder that cannot be listed or read ---

test("a transcript that cannot be stat'ed is not read, nor taken for gone, and a file with no session id is not one", (t) => {
  const dir = projectsDir(t, { 'proj/real.jsonl': transcript('/work/proj', '2026-06-01T00:00:00.000Z') });
  const folder = path.join(dir, 'proj');
  const files = ['real.jsonl', 'ghost.jsonl', 'skip.jsonl'].map((name) => path.join(folder, name));
  const sessionIdFromPath = claude.sessionIdFromPath;
  patch(t, claude, { listTranscripts: () => files, sessionIdFromPath: (file) => (file.endsWith('skip.jsonl') ? null : sessionIdFromPath(file)) });
  const { db, rows, calls } = makeDb();
  rows.set('ghost', { sessionId: 'ghost', folder: 'proj', fileMtime: '2026-01-01T00:00:00.000Z' });
  start(dir, { db });
  refreshFolder('proj');
  assert.deepEqual([...rows.keys()].sort(), ['ghost', 'real']);
  assert.deepEqual(calls.deleted, []);
});

test('a folder whose transcripts name no project is noted as such and read for nothing', (t) => {
  const dir = projectsDir(t, { 'noproject/empty.jsonl': '' });
  const { db, rows, calls } = makeDb();
  start(dir, { db });
  refreshFolder('noproject');
  assert.equal(rows.size, 0);
  assert.equal(calls.folderMeta.length, 1);
  assert.deepEqual(calls.folderMeta[0].slice(0, 2), ['noproject', null]);
});

test('buildProjectsFromCache lists the sessions of the cache by project, what the user set on each, and the sessions still starting', (t) => {
  const dir = projectsDir(t, {
    'known/ignored.txt': 'not a transcript',
    'fromfile/s.jsonl': transcript('/work/delta', '2026-01-02T00:00:00.000Z'),
    'blank/readme.txt': 'no transcript',
    'dupe/ignored.txt': 'x',
    '.git/config': '',
  });
  fs.writeFileSync(path.join(dir, 'a-file'), '');
  const folderMeta = new Map([
    ['known', { projectPath: '/work/gamma' }],
    ['dupe', { projectPath: '/work/alpha' }],
    ['hiddendir', { projectPath: HIDDEN }],
  ]);
  fs.mkdirSync(path.join(dir, 'hiddendir'));
  const global = { hiddenProjects: [HIDDEN], disabledHarnesses: ['codex'] };
  const { db, calls } = makeDb({ cached: ROWS, meta: ALL_META, folderMeta, global });
  start(dir, { db }, { activeSessions: activeSessions() });
  const projects = buildProjectsFromCache();
  const order = projects.map((project) => project.projectPath);
  assert.deepEqual(order.slice(0, 5), ['/work/alpha', '/work/epsilon', '/work/zeta', '/work/theta', '/work/beta']);
  assert.deepEqual(order.slice(5).sort(), ['/work/delta', '/work/gamma']);
  assert.deepEqual(calls.folderMeta, [['fromfile', '/work/delta', 0]], 'a folder the indexer has not seen is noted');
  const [shell, s1, s2] = sessionsOf(projects, '/work/alpha');
  assert.deepEqual([s1.sessionId, s1.name, s1.starred, s1.starTint, s1.pinRank, s1.runtime, s1.aiTitle, s1.projectId, s1.scheduledAt, s1.launchedBy], ['s1', 'Named', 1, 'red', 2, 'claude', 'AI', 'pr', 123, 'boss']);
  assert.deepEqual([s2.sessionId, s2.starTint, s2.pinRank, s2.slug, s2.archived], ['s2', null, null, 'slug', 0]);
  const starting = sessionsOf(projects, '/work/zeta').find(({ sessionId }) => sessionId === 'live5');
  assert.deepEqual(
    [s1, s2, starting].map(({ launchedFrom }) => launchedFrom),
    [undefined, 'An app outside Axiboard', 'An app outside Axiboard'],
    'the app that started it, by its name',
  );
  assert.deepEqual(
    sessionsOf(projects, '/work/beta').map(({ sessionId, launchedBy, origin }) => [sessionId, launchedBy, origin]),
    [['s7', null, 'phone']],
    'where the user started it from',
  );
  assert.deepEqual([shell.sessionId, shell.type, shell.name, shell.starTint, shell.pinRank], ['term4', 'terminal', 'Shell', 'blue', 1]);
  assert.equal(sessionsOf(projects, '/work/alpha').length, 3, 'the archived session, and the one already listed, are left out');
});
