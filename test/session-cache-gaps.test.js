// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-cache.ts where test/reconcile-cache.test.js and
// test/session-cache-same-tick.test.js do not go: the hidden projects that
// come back, the titles other CLIs keep, a transcript that cannot be read or
// stat'ed, the project list built from the cache, the work handed to an
// indexer and the folders the indexing worker reads.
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

const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');

const sessionCache = require(srcPaths.file('session-cache'));
const harnesses = require(srcPaths.file('harnesses'));

const claude = harnesses.getHarness('claude');
const { init, initializeHiddenProjectTimestamps, refreshHarnessTitles, refreshFolder, reconcileCacheFromFilesystem, populateCacheViaWorker,
  buildProjectsFromCache, indexFoldersInWorker, notifyRendererProjectsChanged, sendStatus } = sessionCache;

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
    t.after(() => { object[name] = original; });
  }
}

/** The database calls of the cache over rows kept in memory, and what it was told. */
function makeDb(state = {}) {
  const rows = new Map();
  const calls = { settings: [], folderMeta: [], titles: [], searchTitles: [], deleted: [] };
  const none = () => {};
  const db = {
    getCachedByFolder: folder => [...rows.values()].filter(row => row.folder === folder),
    getCachedSession: id => rows.get(id) || null,
    upsertCachedSessions(sessions) { for (const s of sessions) rows.set(s.sessionId, { ...s }); },
    deleteCachedSession(id) { calls.deleted.push(id); rows.delete(id); },
    getAllFolderMeta: () => state.folderMeta || new Map(),
    getAllMeta: () => state.meta || new Map(),
    getAllCached: () => state.cached || [...rows.values()],
    getSetting: key => (key === 'global' ? state.global : {}),
    setSetting: (key, value) => calls.settings.push([key, value]),
    getMeta: id => (state.meta || new Map()).get(id) || null,
    setFolderMeta: (...args) => calls.folderMeta.push(args),
    updateCachedAiTitle: (id, title) => { calls.titles.push([id, title]); return 1; },
    updateSearchTitle: (id, type, text) => calls.searchTitles.push([id, text]),
    deleteCachedFolder: none, deleteSearchFolder: none, deleteSearchSession: none, upsertSearchEntries: none, setName: none,
    ...state.db,
  };
  return { db, rows, calls };
}

function start(dir, { db, ...rest }, ctx = {}) {
  const logged = [];
  init({ PROJECTS_DIR: dir, activeSessions: new Map(), log: { info: (...a) => logged.push(a.join(' ')), error: (...a) => logged.push(a.join(' ')) }, db, ...ctx });
  return { logged, ...rest };
}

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
  if (readSession) claude.readSessionFile = (...args) => { const session = read(...args); return session && readSession(session); };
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
  const { calls, logged } = refreshHidden(t, { global, db: { withImmediateTransaction: (fn) => { transactions += 1; return fn(); } } });
  assert.equal(transactions, 2, 'the sessions are written and the hidden projects looked at, each in one');
  assert.deepEqual(calls.settings[0][1].hiddenProjects, ['/work/other']);
  assert.deepEqual(calls.settings[0][1].hiddenProjectTimestamps, { '/work/other': SINCE });
  assert.ok(logged.some(line => line.includes(`restored hidden project after new session: ${HIDDEN}`)));
});

test('a project hidden after its transcript was made stays hidden, and a read of other projects asks nothing of the database', (t) => {
  const later = Date.parse('2999-01-01T00:00:00.000Z');
  const hiddenLater = refreshHidden(t, { global: { hiddenProjects: [HIDDEN], hiddenProjectTimestamps: { [HIDDEN]: later } } });
  assert.deepEqual(hiddenLater.calls.settings, []);
  let transactions = 0;
  const other = refreshHidden(t, { global: { hiddenProjects: ['/work/other'] }, db: { withImmediateTransaction: (fn) => { transactions += 1; return fn(); } } });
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
  const titles = new Map([['s1', 'New title'], ['s2', 'Same']]);
  assert.equal(refreshHarnessTitles({ id: 'claude', readSessionTitles: () => titles }), 2);
  assert.deepEqual(calls.titles, [['s1', 'New title'], ['s4', null]]);
  assert.deepEqual(calls.searchTitles, [['s1', 'New title First'], ['s4', 'Given name Fourth']]);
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
  const indexer = Object.fromEntries(['titles', 'folder', 'reconcile', 'populate'].map(name => [name, (...args) => { told.push([name, ...args]); return name; }]));
  const meta = new Map([['alpha', { projectPath: '/work/alpha' }], ['opencode/x', { projectPath: '/work/ignored' }], ['bare', {}], ['seen', { projectPath: HIDDEN }]]);
  const { db } = makeDb({ folderMeta: meta, global: { hiddenProjects: [HIDDEN] } });
  start(projectsDir(t), { db }, { indexer });
  assert.equal(refreshFolder('alpha'), 'folder');
  assert.equal(reconcileCacheFromFilesystem(), 'reconcile');
  assert.equal(populateCacheViaWorker(), 'populate');
  assert.equal(refreshHarnessTitles({ id: 'codex' }), 0);
  assert.deepEqual(told, [['folder', 'alpha'], ['reconcile'], ['populate'], ['titles', 'codex']]);
  assert.deepEqual(buildProjectsFromCache().map(project => project.projectPath), ['/work/alpha']);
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

test('a transcript that cannot be stat\'ed is not read, nor taken for gone, and a file with no session id is not one', (t) => {
  const dir = projectsDir(t, { 'proj/real.jsonl': transcript('/work/proj', '2026-06-01T00:00:00.000Z') });
  const folder = path.join(dir, 'proj');
  const files = ['real.jsonl', 'ghost.jsonl', 'skip.jsonl'].map(name => path.join(folder, name));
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

// --- The project list ---

const ROWS = [
  { sessionId: 's1', projectPath: '/work/alpha', runtime: null, aiTitle: 'AI', modified: '2026-01-05T00:00:00.000Z' },
  { sessionId: 's2', projectPath: '/work/alpha', runtime: 'claude', slug: 'slug', modified: '2026-01-04T00:00:00.000Z' },
  { sessionId: 's3', projectPath: '/work/alpha', runtime: 'claude', modified: '2026-01-03T00:00:00.000Z' },
  { sessionId: 's4', projectPath: null, modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's5', projectPath: HIDDEN, modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's6', projectPath: '/work/gamma', runtime: 'codex', modified: '2026-01-09T00:00:00.000Z' },
  { sessionId: 's7', projectPath: '/work/beta', runtime: 'claude', modified: '2026-01-01T00:00:00.000Z' },
].map(row => ({ summary: 'Summary', firstPrompt: 'Prompt', created: row.modified, messageCount: 2, ...row }));

const ALL_META = new Map([
  ['s1', { name: 'Named', starred: 1, starTint: 'red', pinRank: 2, projectId: 'pr', trackId: 'tr', formerTrackName: 'old', scheduleId: 'sc', scheduledAt: 123, launchedBy: 'boss', squadName: 'squad' }],
  ['s2', { starred: 1, launchedBy: 'client:c1' }], ['s7', { launchedBy: 'user:phone' }],
  ['s3', { archived: 1 }],
  ['term4', { name: 'Shell', starred: 1, starTint: 'blue', pinRank: 1 }], ['live4', { archived: 1 }],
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

const sessionsOf = (projects, projectPath) => projects.find(project => project.projectPath === projectPath).sessions;

test('buildProjectsFromCache lists the sessions of the cache by project, what the user set on each, and the sessions still starting', (t) => {
  const dir = projectsDir(t, {
    'known/ignored.txt': 'not a transcript',
    'fromfile/s.jsonl': transcript('/work/delta', '2026-01-02T00:00:00.000Z'),
    'blank/readme.txt': 'no transcript',
    'dupe/ignored.txt': 'x',
    '.git/config': '',
  });
  fs.writeFileSync(path.join(dir, 'a-file'), '');
  const folderMeta = new Map([['known', { projectPath: '/work/gamma' }], ['dupe', { projectPath: '/work/alpha' }], ['hiddendir', { projectPath: HIDDEN }]]);
  fs.mkdirSync(path.join(dir, 'hiddendir'));
  const global = { hiddenProjects: [HIDDEN], disabledHarnesses: ['codex'] };
  const { db, calls } = makeDb({ cached: ROWS, meta: ALL_META, folderMeta, global });
  start(dir, { db }, { activeSessions: activeSessions() });
  const projects = buildProjectsFromCache();
  const order = projects.map(project => project.projectPath);
  assert.deepEqual(order.slice(0, 5), ['/work/alpha', '/work/epsilon', '/work/zeta', '/work/theta', '/work/beta']);
  assert.deepEqual(order.slice(5).sort(), ['/work/delta', '/work/gamma']);
  assert.deepEqual(calls.folderMeta, [['fromfile', '/work/delta', 0]], 'a folder the indexer has not seen is noted');
  const [shell, s1, s2] = sessionsOf(projects, '/work/alpha');
  assert.deepEqual([s1.sessionId, s1.name, s1.starred, s1.starTint, s1.pinRank, s1.runtime, s1.aiTitle, s1.projectId, s1.scheduledAt, s1.launchedBy], ['s1', 'Named', 1, 'red', 2, 'claude', 'AI', 'pr', 123, 'boss']);
  assert.deepEqual([s2.sessionId, s2.starTint, s2.pinRank, s2.slug, s2.archived], ['s2', null, null, 'slug', 0]);
  const starting = sessionsOf(projects, '/work/zeta').find(({ sessionId }) => sessionId === 'live5');
  assert.deepEqual([s1, s2, starting].map(({ launchedFrom }) => launchedFrom), [undefined, 'An app outside Axiboard', 'An app outside Axiboard'], 'the app that started it, by its name');
  assert.deepEqual(sessionsOf(projects, '/work/beta').map(({ sessionId, launchedBy, origin }) => [sessionId, launchedBy, origin]), [['s7', null, 'phone']], 'where the user started it from');
  assert.deepEqual([shell.sessionId, shell.type, shell.name, shell.starTint, shell.pinRank], ['term4', 'terminal', 'Shell', 'blue', 1]);
  assert.equal(sessionsOf(projects, '/work/alpha').length, 3, 'the archived session, and the one already listed, are left out');
});

test('buildProjectsFromCache names a session still starting from what the CLI and the user gave, and shows the archived ones when asked', (t) => {
  const { db } = makeDb({ cached: ROWS, meta: ALL_META, global: { hiddenProjects: [HIDDEN] } });
  start(projectsDir(t), { db }, { activeSessions: activeSessions() });
  const projects = buildProjectsFromCache(true);
  assert.equal(sessionsOf(projects, '/work/alpha').some(session => session.sessionId === 's3'), true);
  assert.deepEqual(sessionsOf(projects, '/work/eta').map(session => [session.sessionId, session.archived]), [['live4', 1]]);
  const [cli] = sessionsOf(projects, '/work/zeta');
  assert.deepEqual([cli.sessionId, cli.summary, cli.runtime, cli.aiTitle, cli.projectId, cli.trackId], ['live5', 'New session', 'claude', 'CLI title', 'meta-project', 'meta-track']);
  const [codex] = sessionsOf(projects, '/work/theta');
  assert.deepEqual([codex.runtime, codex.aiTitle, codex.projectId, codex.trackId], ['codex', null, 'sp', 'st']);
  const [shell] = sessionsOf(projects, '/work/epsilon');
  assert.deepEqual([shell.type, shell.projectId, shell.trackId, shell.formerTrackName], ['terminal', 'tp', 'tt', 'tf']);
});

test('buildProjectsFromCache puts the projects with sessions first, the newest first, and the empty ones last', (t) => {
  const rows = [
    { sessionId: 'a', projectPath: '/work/older', modified: '2026-01-01T00:00:00.000Z' },
    { sessionId: 'b', projectPath: '/work/newer', modified: '2026-03-01T00:00:00.000Z' },
  ].map(row => ({ summary: 's', firstPrompt: 'p', created: row.modified, messageCount: 1, ...row }));
  const dir = projectsDir(t);
  for (const name of ['one', 'two', 'three']) fs.mkdirSync(path.join(dir, name));
  const folderMeta = new Map([['one', { projectPath: '/work/empty-one' }], ['two', { projectPath: '/work/empty-two' }], ['three', { projectPath: '/work/empty-three' }]]);
  const { db } = makeDb({ cached: rows, folderMeta });
  start(dir, { db });
  const order = buildProjectsFromCache().map(project => project.projectPath);
  assert.deepEqual(order.slice(0, 2), ['/work/newer', '/work/older']);
  assert.deepEqual(order.slice(2).sort(), ['/work/empty-one', '/work/empty-three', '/work/empty-two']);
  const nothing = makeDb({ cached: [] });
  start(dir, nothing);
  assert.deepEqual(buildProjectsFromCache(), []);
});

// --- The folders the indexing worker reads ---

const sessionFiles = (count) => Object.fromEntries(Array.from({ length: count }, (_, i) => [`proj/s${i}.jsonl`, transcript('/work/proj', '2026-06-01T00:00:00.000Z')]));

test('indexFoldersInWorker reads a folder in batches, rests between them, and says which folder it is on', async (t) => {
  const dir = projectsDir(t, { ...sessionFiles(9), 'proj/blank.jsonl': '' });
  const { db, rows } = makeDb();
  start(dir, { db });
  const said = [];
  const result = await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0, progress: (info) => said.push(info.text) });
  assert.deepEqual(result, { count: 9, changed: true });
  assert.equal(rows.size, 9);
  assert.deepEqual(said, ['Indexing folders (1/1)…']);
});

test('indexFoldersInWorker gives the sessions the titles their CLI keeps, and none when it keeps none', async (t) => {
  const dir = projectsDir(t, sessionFiles(2));
  const { db, rows } = makeDb();
  start(dir, { db });
  patch(t, claude, { readSessionTitles: () => new Map([['s0', 'Kept title']]) });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.deepEqual([rows.get('s0').aiTitle, rows.get('s1').aiTitle], ['Kept title', null]);
});

test('indexFoldersInWorker tells a folder it cannot index and goes on with the next ones and with the titles', async (t) => {
  const dir = projectsDir(t, { 'bad/a.jsonl': transcript('/work/bad', '2026-06-01T00:00:00.000Z'), ...sessionFiles(1) });
  const { db, rows, calls } = makeDb();
  const { logged } = start(dir, { db });
  const read = claude.readSessionFile;
  let asked = 0;
  const fail = () => { throw new Error('unreadable transcript'); };
  patch(t, claude, {
    available: () => true,
    readSessionFile: (file, ...rest) => (file.includes(`${path.sep}bad${path.sep}`) ? fail() : read(file, ...rest)),
    readSessionTitles: () => new Map([['s0', ++asked === 1 ? 'First' : 'Second']]),
  });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['bad', 'proj'], pauseMs: 0 }), { count: 1, changed: true });
  assert.deepEqual([...rows.keys()], ['s0'], 'the folder after the bad one is indexed');
  assert.equal(logged.filter((line) => line.includes('Error indexing folder bad') && line.includes('unreadable transcript')).length, 1);
  assert.deepEqual(calls.titles, [['s0', 'Second']], 'the titles are refreshed at the end of the pass');
});

test('indexFoldersInWorker leaves a folder to be read again when a transcript grew meanwhile, from where it was', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const folderMeta = new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: 42 }]]);
  const { db, calls } = makeDb({ folderMeta });
  start(dir, { db });
  patch(t, claude, { sessionStamp: () => 'a later stamp' });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(calls.folderMeta.at(-1)[2], 42);
  const fresh = makeDb();
  start(dir, fresh);
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(fresh.calls.folderMeta.at(-1)[2], 0, 'a folder never indexed starts from 0');
});

test('indexFoldersInWorker counts a folder without a project and a session that left as a change, and skips what is up to date', async (t) => {
  const dir = projectsDir(t, { 'noproject/empty.jsonl': '', ...sessionFiles(1) });
  const stat = fs.statSync(path.join(dir, 'proj'));
  const { db, rows } = makeDb({ folderMeta: new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: stat.mtimeMs + 10000 }]]) });
  rows.set('left', { sessionId: 'left', folder: 'noproject', fileMtime: 'x' });
  start(dir, { db });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['noproject'], pauseMs: 0 }), { count: 0, changed: true });
  const upToDate = await indexFoldersInWorker({ pauseMs: 0 });
  assert.equal(upToDate.count, 0, 'proj is as it was indexed');
  rows.set('gone', { sessionId: 'gone', folder: 'proj', fileMtime: 'x' });
  assert.equal((await indexFoldersInWorker({ folders: ['proj'], force: true, pauseMs: 0 })).changed, true);
  assert.equal(rows.has('gone'), false);
});

test('indexFoldersInWorker logs what stopped a folder, and ends the pass with what it did write', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const { db } = makeDb({ db: { upsertCachedSessions() { throw new Error('database is locked'); } } });
  const { logged } = start(dir, { db });
  assert.deepEqual(await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 }), { count: 0, changed: false });
  assert.ok(logged.some(line => line.includes('Error indexing folder') && line.includes('database is locked')));
});

test('indexFoldersInWorker reads a session without text, and does not take a transcript that was removed meanwhile for read to its end', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const { db, rows, calls } = makeDb({ folderMeta: new Map([['proj', { projectPath: '/work/proj', indexMtimeMs: 9 }]]) });
  start(dir, { db });
  const read = claude.readSessionFile;
  patch(t, claude, {
    readSessionFile: (file, ...rest) => {
      const session = read(file, ...rest);
      fs.rmSync(file);
      return { ...session, textContent: undefined };
    },
  });
  await indexFoldersInWorker({ folders: ['proj'], pauseMs: 0 });
  assert.equal(rows.size, 1);
  assert.equal(calls.folderMeta.at(-1)[2], 9, 'its folder is read again');
});

test('indexFoldersInWorker counts the titles that changed in the CLIs that are there, and none in one switched off', async (t) => {
  const cached = [{ sessionId: 's0', runtime: 'claude', aiTitle: 'Old', summary: 'Zero' }];
  patch(t, claude, { available: () => true, readSessionTitles: () => new Map([['s0', 'New']]) });
  const there = makeDb({ cached });
  start(projectsDir(t), there);
  assert.deepEqual(await indexFoldersInWorker({ folders: [], pauseMs: 0 }), { count: 0, changed: true });
  assert.deepEqual(there.calls.titles, [['s0', 'New']]);
  const off = makeDb({ cached, global: { disabledHarnesses: ['claude'] } });
  start(projectsDir(t), off);
  assert.deepEqual(await indexFoldersInWorker({ folders: [], pauseMs: 0 }), { count: 0, changed: false });
});

// --- The pass over every folder ---

test('reconcileCacheFromFilesystem goes on past a folder it cannot read and one it cannot write', (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  fs.mkdirSync(path.join(dir, 'bad'));
  const errors = t.mock.method(console, 'error', () => {});
  const folderStamp = (folder) => {
    if (folder === 'bad') throw new Error('unreadable');
    return 1;
  };
  patch(t, claude, { folderStamp });
  const folderMeta = new Map([['bad', { projectPath: '/work/bad', indexMtimeMs: 1 }]]);
  const { db } = makeDb({ folderMeta, db: { upsertCachedSessions() { throw new Error('disk full'); } } });
  start(dir, { db });
  assert.equal(reconcileCacheFromFilesystem(), null);
  assert.deepEqual(errors.mock.calls.map(call => [call.arguments[1], String(call.arguments[2])]), [['bad', 'Error: unreadable'], ['proj', 'Error: disk full']]);
});

test('the folders of a CLI that cannot list them are left out of the pass, and the others are listed', async (t) => {
  const dir = projectsDir(t, sessionFiles(1));
  const opencode = harnesses.getHarness('opencode');
  patch(t, opencode, { available: () => true, listFolders: () => { throw new Error('no database'); }, readSessionTitles: () => null });
  const { db, rows } = makeDb();
  start(dir, { db });
  assert.equal((await indexFoldersInWorker({ pauseMs: 0 })).count, 1);
  assert.deepEqual([...rows.keys()], ['s0']);
});
