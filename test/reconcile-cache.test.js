// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { EMPTY, writeSession, makeFakeDb } = require('./helpers/reconcile-cache-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const sessionCache = require(srcPaths.file('session-cache'));
const { getFolderIndexMtimeMs } = require(srcPaths.file('folder-index-state'));

function writeNamedSession(folderPath, cwd, sessionId, timestamp) {
  fs.mkdirSync(folderPath, { recursive: true });
  const line = JSON.stringify({
    type: 'user',
    cwd,
    timestamp,
    message: { role: 'user', content: 'hello' },
  });
  fs.writeFileSync(path.join(folderPath, sessionId + '.jsonl'), line + '\n', 'utf8');
}

test('refreshFolder upgrades only new or changed transcripts to full conversation search', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-conversation-search-'));
  try {
    const folder = 'project';
    const folderPath = path.join(projectsDir, folder);
    fs.mkdirSync(folderPath);
    const oldText = 'original conversation '.repeat(500) + ' move_fna_lines';
    const write = (id, text) => fs.writeFileSync(path.join(folderPath, `${id}.jsonl`), JSON.stringify({ type: 'user', cwd: '/tmp/project', message: { content: text } }) + '\n');
    write('changed', oldText);
    write('unchanged', oldText);

    const fake = makeFakeDb(new Map());
    const searchEntries = new Map();
    const writes = [];
    for (const id of ['changed', 'unchanged']) {
      const row = require(srcPaths.file('harnesses/claude')).readSessionFile(path.join(folderPath, `${id}.jsonl`), folder, '/tmp/project');
      fake.cachedRows.push({ ...row, headHash: 'v2:' + row.headHash.slice(3), textContent: 'legacy excerpt' });
      searchEntries.set(id, 'legacy excerpt');
    }
    fake.db.getCachedByFolder = (key) => fake.cachedRows.filter((row) => row.folder === key);
    fake.db.getCachedSession = (id) => fake.cachedRows.find((row) => row.sessionId === id) || null;
    fake.db.upsertCachedSessions = (sessions) => {
      for (const session of sessions) {
        const old = fake.cachedRows.find((row) => row.sessionId === session.sessionId);
        if (old) Object.assign(old, session);
        else fake.cachedRows.push(session);
      }
    };
    fake.db.deleteSearchSession = (id) => searchEntries.delete(id);
    fake.db.upsertSearchEntries = (entries) => {
      for (const entry of entries) {
        writes.push(entry.id);
        searchEntries.set(entry.id, entry.body);
      }
    };
    sessionCache.init({ PROJECTS_DIR: projectsDir, activeSessions: new Map(), getMainWindow: () => null, log: console, db: fake.db });

    sessionCache.refreshFolder(folder);
    assert.deepEqual(writes, [], 'deploying the parser must not reindex unchanged files');

    const changedFile = path.join(folderPath, 'changed.jsonl');
    const previousMtime = fs.statSync(changedFile).mtimeMs;
    fs.appendFileSync(changedFile, JSON.stringify({ type: 'assistant', message: { content: 'new reply' } }) + '\n');
    fs.utimesSync(changedFile, new Date(), new Date(previousMtime + 5000));
    write('new', oldText);
    sessionCache.refreshFolder(folder);

    assert.deepEqual(writes.sort(), ['changed', 'new']);
    assert.equal(searchEntries.get('changed'), oldText + '\nnew reply', 'a changed file contributes its entire history');
    assert.equal(searchEntries.get('new'), oldText);
    assert.equal(searchEntries.get('unchanged'), 'legacy excerpt');

    writes.length = 0;
    sessionCache.refreshFolder(folder);
    assert.deepEqual(writes, [], 'the updated file mtime must prevent repeated indexing');
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('reconcileCacheFromFilesystem indexes new and stale folders but skips up-to-date ones', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-reconcile-'));
  try {
    // never-indexed (no meta), stale (meta older than disk), and up-to-date folders
    writeSession(path.join(projectsDir, 'proj-new'), '/tmp/proj-new');
    writeSession(path.join(projectsDir, 'proj-stale'), '/tmp/proj-stale');
    writeSession(path.join(projectsDir, 'proj-current'), '/tmp/proj-current');

    const metaMap = new Map();
    metaMap.set('proj-stale', { folder: 'proj-stale', projectPath: '/tmp/proj-stale', indexMtimeMs: 0 });
    metaMap.set('proj-current', {
      folder: 'proj-current',
      projectPath: '/tmp/proj-current',
      indexMtimeMs: getFolderIndexMtimeMs(path.join(projectsDir, 'proj-current')),
    });

    // Keep the machine's real ~/.codex out of a Claude-only test.
    const fake = makeFakeDb(metaMap, { disabledHarnesses: ['codex'] });
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.reconcileCacheFromFilesystem();

    assert.ok(fake.indexedFolders.has('proj-new'), 'new folder should be indexed');
    assert.ok(fake.indexedFolders.has('proj-stale'), 'stale folder (older indexMtimeMs) should be re-indexed');
    assert.ok(!fake.indexedFolders.has('proj-current'), 'up-to-date folder should be skipped');
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('an append arriving during refresh remains eligible for the next reconciliation', () => {
  const claude = require(srcPaths.file('harnesses/claude'));
  const originalRead = claude.readSessionFile;
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-concurrent-append-'));
  const folder = 'project';
  const folderPath = path.join(projectsDir, folder);
  try {
    writeSession(folderPath, '/tmp/project');
    const file = path.join(folderPath, 'session.jsonl');
    const before = getFolderIndexMtimeMs(folderPath);
    const metaMap = new Map();
    const fake = makeFakeDb(metaMap, { disabledHarnesses: ['codex'] });
    fake.db.getCachedByFolder = () => fake.cachedRows;
    fake.db.getCachedSession = (id) => fake.cachedRows.find((r) => r.sessionId === id) || null;
    sessionCache.init({ PROJECTS_DIR: projectsDir, activeSessions: new Map(), getMainWindow: () => null, log: console, db: fake.db });
    claude.readSessionFile = (...args) => {
      const row = originalRead(...args);
      fs.appendFileSync(file, JSON.stringify({ type: 'assistant', message: 'arrived during refresh' }) + '\n');
      const later = new Date(before + 5000);
      fs.utimesSync(file, later, later);
      return row;
    };
    sessionCache.refreshFolder(folder);
    claude.readSessionFile = originalRead;
    assert.equal(fake.cachedRows[0].messageCount, 1);
    assert.ok(metaMap.get(folder).indexMtimeMs < getFolderIndexMtimeMs(folderPath));
    fake.indexedFolders.clear();
    sessionCache.reconcileCacheFromFilesystem();
    assert.ok(fake.indexedFolders.has(folder), 'the late append must not be acknowledged without parsing it');
    assert.equal(fake.cachedRows.at(-1).messageCount, 2);
  } finally {
    claude.readSessionFile = originalRead;
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('a new session restores a hidden project', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-restore-hidden-'));
  const projectPath = '/tmp/hidden-worktree';
  const folder = 'hidden-worktree';
  const hiddenAt = Date.now();
  const settings = {
    hiddenProjects: [projectPath],
    hiddenProjectTimestamps: { [projectPath]: hiddenAt },
  };

  try {
    writeNamedSession(path.join(projectsDir, folder), projectPath, 'new-session', new Date(hiddenAt + 1000).toISOString());
    const fake = makeFakeDb(new Map(), settings);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.refreshFolder(folder);

    assert.deepEqual(settings.hiddenProjects, []);
    assert.equal(settings.hiddenProjectTimestamps[projectPath], undefined);
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('activity in an old session does not restore a hidden project', () => {
  const projectsDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-keep-hidden-'));
  const projectPath = '/tmp/hidden-worktree';
  const folder = 'hidden-worktree';

  try {
    const oldCreatedAt = Date.now() - 1000;
    writeNamedSession(path.join(projectsDir, folder), projectPath, 'old-session', new Date(oldCreatedAt).toISOString());
    const sessionFile = path.join(projectsDir, folder, 'old-session.jsonl');
    const hiddenAt = Math.max(Date.now(), fs.statSync(sessionFile).birthtimeMs + 1);
    const settings = {
      hiddenProjects: [projectPath],
      hiddenProjectTimestamps: { [projectPath]: hiddenAt },
    };
    fs.appendFileSync(
      sessionFile,
      JSON.stringify({
        type: 'assistant',
        timestamp: new Date(hiddenAt + 1000).toISOString(),
        message: { role: 'assistant', content: 'new activity' },
      }) + '\n',
    );
    const fake = makeFakeDb(new Map(), settings);
    sessionCache.init({
      PROJECTS_DIR: projectsDir,
      activeSessions: new Map(),
      getMainWindow: () => null,
      log: console,
      db: fake.db,
    });

    sessionCache.refreshFolder(folder);

    assert.deepEqual(settings.hiddenProjects, [projectPath]);
  } finally {
    fs.rmSync(projectsDir, { recursive: true, force: true });
  }
});

test('hidden projects from older settings receive a baseline timestamp', () => {
  const settings = { hiddenProjects: ['/tmp/legacy-hidden'] };
  const fake = makeFakeDb(new Map(), settings);
  sessionCache.init({
    PROJECTS_DIR: EMPTY,
    activeSessions: new Map(),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });

  sessionCache.initializeHiddenProjectTimestamps(12345);

  assert.equal(settings.hiddenProjectTimestamps['/tmp/legacy-hidden'], 12345);
});

test('a live plain terminal keeps its project filing across renderer reloads', () => {
  const fake = makeFakeDb(new Map());
  sessionCache.init({
    PROJECTS_DIR: EMPTY,
    activeSessions: new Map([
      [
        'terminal-1',
        {
          exited: false,
          isPlainTerminal: true,
          projectPath: '/tmp/attached-repo',
          projectId: 'project-1',
          trackId: 'track-1',
          _openedAt: 12345,
        },
      ],
    ]),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });

  const projects = sessionCache.buildProjectsFromCache(false);
  const terminal = projects.flatMap((project) => project.sessions).find((session) => session.sessionId === 'terminal-1');
  assert.equal(terminal.projectId, 'project-1');
  assert.equal(terminal.trackId, 'track-1');
});

test('a CLI session with no transcript yet is listed once, under its real id', () => {
  const fake = makeFakeDb(new Map());
  const forked = { exited: false, runtime: 'claude', realSessionId: 'real-fork', projectPath: '/tmp/app', _openedAt: 20 };
  sessionCache.init({
    PROJECTS_DIR: EMPTY,
    activeSessions: new Map([
      ['phone-1', { exited: false, runtime: 'codex', projectPath: '/tmp/app', projectId: 'p1', trackId: null, _openedAt: 10 }],
      ['temp-fork', forked],
      ['real-fork', forked],
      ['gone', { exited: true, runtime: 'claude', projectPath: '/tmp/app', _openedAt: 5 }],
    ]),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });

  const sessions = sessionCache.buildProjectsFromCache(false).flatMap((project) => project.sessions);
  assert.deepEqual(sessions.map((s) => s.sessionId).sort(), ['phone-1', 'real-fork']);
  const fromPhone = sessions.find((s) => s.sessionId === 'phone-1');
  assert.equal(fromPhone.runtime, 'codex');
  assert.equal(fromPhone.projectId, 'p1');
  assert.equal(fromPhone.summary, 'New session');
});

test('a CLI session with no transcript yet keeps the name it was given and shows the CLI title', () => {
  const fake = makeFakeDb(new Map());
  fake.db.getAllMeta = () =>
    new Map([
      ['named', { sessionId: 'named', name: 'Sw app', starred: 1, archived: 0, projectId: 'p1', trackId: 't1' }],
      ['hidden', { sessionId: 'hidden', name: null, archived: 1 }],
    ]);
  sessionCache.init({
    PROJECTS_DIR: EMPTY,
    activeSessions: new Map([
      ['named', { exited: false, runtime: 'claude', projectPath: '/tmp/app', _openedAt: 10, _cliTitle: 'Files tab explorer' }],
      ['titled', { exited: false, runtime: 'claude', projectPath: '/tmp/app', _openedAt: 20, _cliTitle: 'Fix the rename' }],
      ['hidden', { exited: false, runtime: 'claude', projectPath: '/tmp/app', _openedAt: 30 }],
    ]),
    getMainWindow: () => null,
    log: console,
    db: fake.db,
  });

  const sessions = sessionCache.buildProjectsFromCache(false).flatMap((project) => project.sessions);
  const named = sessions.find((s) => s.sessionId === 'named');
  // Renamed by hand before the CLI wrote anything: the name wins, as for any session.
  assert.equal(named.name, 'Sw app');
  assert.equal(named.aiTitle, 'Files tab explorer');
  assert.equal(named.starred, 1);
  assert.equal(named.projectId, 'p1');
  assert.equal(named.trackId, 't1');
  const titled = sessions.find((s) => s.sessionId === 'titled');
  assert.equal(titled.name, null);
  assert.equal(titled.aiTitle, 'Fix the rename');
  assert.equal(
    sessions.some((s) => s.sessionId === 'hidden'),
    false,
  );
  assert.equal(
    sessionCache
      .buildProjectsFromCache(true)
      .flatMap((p) => p.sessions)
      .some((s) => s.sessionId === 'hidden'),
    true,
  );
});
