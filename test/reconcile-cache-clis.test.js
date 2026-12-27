// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// session-cache.ts: the Codex folders, the worker, and the CLIs that are switched off and on.
const srcPaths = require('../testing/paths');
const { EMPTY, writeSession, makeFakeDb, writeRollout } = require('./helpers/reconcile-cache-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sessionCache = require(srcPaths.file('session-cache'));

// A codex date folder holds sessions from many projects, so it has no
// folder-level project path. refreshFolder used to bail on exactly that
// condition, which would have skipped every codex folder silently.
test('reconcile indexes codex date folders even though they have no folder project', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claude-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-'));
  const prevHome = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = codexHome;
    writeRollout(path.join(codexHome, 'sessions', '2026', '08', '26'), '/tmp/some-project');

    const metaMap = new Map();
    const fake = makeFakeDb(metaMap);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.reconcileCacheFromFilesystem();
    assert.ok(fake.indexedFolders.has('codex/2026/08/26'), 'codex folder should be indexed');
    // cache_meta records a null project for it — many projects share the folder.
    assert.equal(metaMap.get('codex/2026/08/26').projectPath, null);

    // Second pass: unchanged on disk, so the mtime gate must skip it. Without
    // this the date folders would be fully re-read on every get-projects call.
    const second = makeFakeDb(metaMap);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: second.db,
    });
    sessionCache.reconcileCacheFromFilesystem();
    assert.equal(second.indexedFolders.size, 0, 'up-to-date codex folder should be skipped');
  } finally {
    if (prevHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prevHome;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

// A cleared cache can mean gigabytes of Codex transcripts to re-read. Doing that
// on the main process stalls the window and every terminal until it finishes.
test('a large reconcile pass reads transcripts on a worker, then writes them', async () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claude-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-'));
  const prevHome = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = codexHome;
    writeRollout(path.join(codexHome, 'sessions', '2026', '08', '26'), '/tmp/some-project');

    const metaMap = new Map();
    const fake = makeFakeDb(metaMap);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
      inlineReadLimitBytes: 0,
    });

    const pending = sessionCache.reconcileCacheFromFilesystem();
    assert.ok(pending, 'a pass over the limit hands its reads to a worker');
    assert.equal(fake.cachedRows.length, 0, 'nothing is written before the worker reports');
    assert.equal(sessionCache.reconcileCacheFromFilesystem(), pending, 'a folder the worker owns is not planned again while it reads');

    await pending;
    assert.ok(fake.indexedFolders.has('codex/2026/08/26'));
    assert.equal(fake.cachedRows.length, 1);
    assert.equal(fake.cachedRows[0].projectPath, '/tmp/some-project');
    assert.equal(metaMap.get('codex/2026/08/26').projectPath, null);

    assert.equal(sessionCache.reconcileCacheFromFilesystem(), null, 'an up-to-date folder needs no worker');
    assert.equal(fake.cachedRows.length, 1);
  } finally {
    if (prevHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prevHome;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test('a new Codex session also restores its hidden project', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claude-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-'));
  const prevHome = process.env.CODEX_HOME;
  const projectPath = '/tmp/hidden-codex-project';
  const hiddenAt = Date.parse('2026-08-25T00:00:00Z');
  const settings = {
    hiddenProjects: [projectPath],
    hiddenProjectTimestamps: { [projectPath]: hiddenAt },
  };
  try {
    process.env.CODEX_HOME = codexHome;
    writeRollout(path.join(codexHome, 'sessions', '2026', '08', '26'), projectPath);
    const fake = makeFakeDb(new Map(), settings);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.refreshFolder('codex/2026/08/26');

    assert.deepEqual(settings.hiddenProjects, []);
  } finally {
    if (prevHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prevHome;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test('reconcile captures Codex auto-titles and rename changes without a transcript change', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claude-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-'));
  const prevHome = process.env.CODEX_HOME;
  try {
    process.env.CODEX_HOME = codexHome;
    writeRollout(path.join(codexHome, 'sessions', '2026', '08', '26'), '/tmp/titled-project');
    const indexPath = path.join(codexHome, 'session_index.jsonl');
    fs.writeFileSync(
      indexPath,
      JSON.stringify({
        id: '01a03f6c-fdf9-7c83-86e3-c388f81d765c',
        thread_name: 'Automatic title',
        updated_at: '2026-08-26T10:01:00Z',
      }) + '\n',
    );

    const fake = makeFakeDb(new Map());
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.reconcileCacheFromFilesystem();
    assert.equal(fake.cachedRows[0].aiTitle, 'Automatic title');

    fs.appendFileSync(
      indexPath,
      JSON.stringify({
        id: '01a03f6c-fdf9-7c83-86e3-c388f81d765c',
        thread_name: 'Renamed in Codex',
        updated_at: '2026-08-26T10:02:00Z',
      }) + '\n',
    );
    fake.indexedFolders.clear();

    sessionCache.reconcileCacheFromFilesystem();
    assert.equal(fake.indexedFolders.size, 0, 'the unchanged rollout stays behind the mtime gate');
    assert.equal(fake.cachedRows[0].aiTitle, 'Renamed in Codex');
  } finally {
    if (prevHome === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prevHome;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test('a codex home that does not exist contributes nothing, and an installed Claude is listed once, through PROJECTS_DIR', () => {
  // A home of its own, where Claude is installed: what counts as installed must not depend on the computer.
  const home = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-nocodex-'));
  const projectsDir = path.join(home, '.claude', 'projects');
  const previous = { HOME: process.env.HOME, CODEX_HOME: process.env.CODEX_HOME };
  try {
    Object.assign(process.env, { HOME: home, CODEX_HOME: path.join(home, 'definitely-absent') });
    writeSession(path.join(projectsDir, 'proj'), '/tmp/proj');

    const fake = makeFakeDb(new Map());
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.reconcileCacheFromFilesystem();
    assert.deepEqual([...fake.indexedFolders], ['proj'], 'the claude folder, once, and nothing of codex');
  } finally {
    for (const [name, value] of Object.entries(previous))
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    fs.rmSync(home, { recursive: true, force: true });
  }
});

// --- switching a CLI off and on ---

function setUpBoth(globalSettings) {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-claude-'));
  const codexHome = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-codex-'));
  process.env.CODEX_HOME = codexHome;
  writeSession(path.join(projectsDir, 'proj'), '/tmp/proj');
  writeRollout(path.join(codexHome, 'sessions', '2026', '08', '26'), '/tmp/codex-project');
  const metaMap = new Map();
  const fake = makeFakeDb(metaMap, globalSettings);
  sessionCache.init({
    PROJECTS_DIR: projectsDir,
    activeSessions: new Map(),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });
  return { projectsDir, codexHome, metaMap, fake };
}

test('a disabled CLI is not scanned at all', () => {
  const prev = process.env.CODEX_HOME;
  const { projectsDir, codexHome, fake } = setUpBoth({ disabledHarnesses: ['codex'] });
  try {
    sessionCache.reconcileCacheFromFilesystem();
    assert.ok(fake.indexedFolders.has('proj'), 'the enabled CLI is still scanned');
    assert.equal([...fake.indexedFolders].filter((f) => f.startsWith('codex/')).length, 0, 'the disabled CLI is not read from disk');
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test('Claude can be the one switched off', () => {
  const prev = process.env.CODEX_HOME;
  const { projectsDir, codexHome, fake } = setUpBoth({ disabledHarnesses: ['claude'] });
  try {
    sessionCache.reconcileCacheFromFilesystem();
    assert.ok(fake.indexedFolders.has('codex/2026/08/26'));
    assert.ok(!fake.indexedFolders.has('proj'), 'the Claude projects dir is not read');
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

// The question this whole design turns on: if a disabled CLI is never scanned,
// does switching it back on actually pick up what it did in the meantime?
test('switching a CLI back on scans what it missed', () => {
  const prev = process.env.CODEX_HOME;
  const settings = { disabledHarnesses: ['codex'] };
  const { projectsDir, codexHome, metaMap, fake } = setUpBoth(settings);
  try {
    sessionCache.reconcileCacheFromFilesystem();
    assert.equal([...fake.indexedFolders].filter((f) => f.startsWith('codex/')).length, 0);

    // A codex session happens while it is switched off.
    writeRollout(path.join(codexHome, 'sessions', '2026', '08', '27'), '/tmp/while-off');

    // Switch it on and reconcile, exactly as set-setting does.
    settings.disabledHarnesses = [];
    const after = makeFakeDb(metaMap, settings);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: after.db,
    });
    sessionCache.reconcileCacheFromFilesystem();

    assert.ok(after.indexedFolders.has('codex/2026/08/26'), 'history from before it was switched off');
    assert.ok(after.indexedFolders.has('codex/2026/08/27'), 'the session it had while switched off');
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test("a disabled CLI's sessions are hidden but its cached rows are kept", () => {
  const prev = process.env.CODEX_HOME;
  const settings = {};
  const { projectsDir, codexHome, fake } = setUpBoth(settings);
  try {
    sessionCache.reconcileCacheFromFilesystem();
    const shown = () =>
      sessionCache
        .buildProjectsFromCache(true)
        .flatMap((p) => p.sessions)
        .map((s) => s.runtime || 'claude');

    assert.ok(shown().includes('codex'), 'listed while switched on');

    settings.disabledHarnesses = ['codex'];
    assert.ok(!shown().includes('codex'), 'hidden while switched off');
    assert.ok(shown().includes('claude'), 'the other CLI is unaffected');
    // Nothing was deleted — that is what makes switching back on cheap.
    assert.ok(
      fake.cachedRows.some((r) => r.runtime === 'codex'),
      'rows kept in the cache',
    );

    settings.disabledHarnesses = [];
    assert.ok(shown().includes('codex'), 'listed again immediately, with no re-index');
  } finally {
    if (prev === undefined) delete process.env.CODEX_HOME;
    else process.env.CODEX_HOME = prev;
    fs.rmSync(projectsDir, { recursive: true, force: true });
    fs.rmSync(codexHome, { recursive: true, force: true });
  }
});

test('a live plain terminal keeps the name and star it was given', () => {
  const fake = makeFakeDb(new Map());
  fake.db.getAllMeta = () => new Map([['terminal-1', { name: 'dev server', starred: 1 }]]);
  sessionCache.init({
    PROJECTS_DIR: EMPTY,
    activeSessions: new Map([['terminal-1', { exited: false, isPlainTerminal: true, projectPath: '/tmp/attached-repo', _openedAt: 12345 }]]),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });

  const terminal = sessionCache
    .buildProjectsFromCache(false)
    .flatMap((project) => project.sessions)
    .find((session) => session.sessionId === 'terminal-1');
  assert.equal(terminal.name, 'dev server');
  assert.equal(terminal.starred, 1);
});
