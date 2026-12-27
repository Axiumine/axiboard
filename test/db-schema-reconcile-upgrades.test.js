// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// db.ts: an older or foreign database is brought up to date without losing rows.
const srcPaths = require('../testing/paths');
const { runInElectronNode, loadDbModule, inspectDb, PROJECT_TABLES } = require('./helpers/db-schema-reconcile-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

test('deleting tracks retains their names and optionally archives only their sessions', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-delete-track-'));
  try {
    const r = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      const db = require(${JSON.stringify(srcPaths.file('db'))});
      db.insertTrack({ id: 'keep', projectId: 'project', name: 'Keep work', created: '2026-09-05' });
      db.insertTrack({ id: 'archive', projectId: 'project', name: 'Finished work', created: '2026-09-05' });
      db.setSessionAssignment('active', 'project', 'keep');
      db.setSessionAssignment('done', 'project', 'archive');
      db.setSessionAssignment('already-archived', 'project', 'archive');
      db.setArchived('already-archived', 1);
      db.setSessionAssignment('unrelated', 'project', null);
      assert.deepEqual(db.deleteTrack('keep'), ['active']);
      assert.equal(db.getMeta('active').archived, 0);
      assert.equal(db.getMeta('active').formerTrackName, 'Keep work');
      assert.equal(db.getMeta('active').trackId, null);
      assert.deepEqual(new Set(db.deleteTrack('archive', { archiveSessions: true })), new Set(['done', 'already-archived']));
      for (const id of ['done', 'already-archived']) {
        const meta = db.getMeta(id);
        assert.equal(meta.projectId, 'project');
        assert.equal(meta.trackId, null);
        assert.equal(meta.formerTrackName, 'Finished work');
        assert.equal(meta.archived, 1);
      }
      assert.equal(db.getTrack('keep'), null);
      assert.equal(db.getTrack('archive'), null);
      assert.equal(db.getMeta('unrelated').archived, 0);
      db.closeDb();
      delete require.cache[require.resolve(${JSON.stringify(srcPaths.file('db'))})];
      const reopened = require(${JSON.stringify(srcPaths.file('db'))});
      assert.equal(reopened.getMeta('done').formerTrackName, 'Finished work');
      reopened.closeDb();
    `,
      dir,
    );
    assert.equal(r.status, 0, r.stderr);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// The project tables and the two session_meta columns are added by inspecting
// the schema, not by db_version, so a database from before projects existed
// gets them without losing its names, stars or archive flags.
test('projects tables and session_meta columns are added to an older database', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-projects-'));
  try {
    const seed = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      db.exec('CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, name TEXT, starred INTEGER DEFAULT 0, archived INTEGER DEFAULT 0)');
      db.exec(\`CREATE TABLE session_cache (
        sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
        summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
        messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT, fileMtime TEXT,
        runtime TEXT DEFAULT 'claude', sessionFile TEXT
      )\`);
      db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
      db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '4')").run();
      db.prepare("INSERT INTO session_meta (sessionId, name, starred, archived) VALUES ('s1', 'kept', 1, 0)").run();
      // A projects table from the first Phase 1 build, before defaultCwd existed.
      db.exec(\`CREATE TABLE projects (
        id TEXT PRIMARY KEY, name TEXT NOT NULL, slug TEXT NOT NULL UNIQUE, root TEXT NOT NULL,
        status TEXT NOT NULL DEFAULT 'active', sharedBranch INTEGER NOT NULL DEFAULT 1,
        branchName TEXT, created TEXT NOT NULL, modified TEXT NOT NULL
      )\`);
      db.prepare("INSERT INTO projects (id, name, slug, root, created, modified) VALUES ('p1', 'P', 'p', '/tmp/p', 'x', 'x')").run();
    `,
      dir,
    );
    assert.equal(seed.status, 0, seed.stderr);

    const r = loadDbModule(dir);
    assert.equal(r.status, 0, r.stderr);

    const state = inspectDb(dir);
    for (const t of PROJECT_TABLES) assert.ok(state.tables.includes(t), `${t} table created`);
    assert.ok(state.metaCols.includes('projectId') && state.metaCols.includes('trackId'));
    for (const col of ['launchedBy', 'squadId', 'squadName', 'controlTokenHash', 'opencodeText']) assert.ok(state.metaCols.includes(col), `${col} added to an older session_meta`);
    assert.ok(state.projectCols.includes('defaultCwd'), 'defaultCwd added to an existing projects table');

    const after = JSON.parse(
      runInElectronNode(
        `
      const db = require(${JSON.stringify(srcPaths.file('db.js'))});
      db.setSessionAssignment('s1', 'p1', null);
      db.setSessionAssignment('s2', 'p1', 't1');
      db.copySessionAssignment('s1', 's3');
      db.moveSessionAssignment('s2', 's4');
      console.log(JSON.stringify({
        s1: db.getMeta('s1'), s2: db.getMeta('s2'), s3: db.getMeta('s3'), s4: db.getMeta('s4'),
      }));
    `,
        dir,
      )
        .stdout.trim()
        .split('\n')
        .pop(),
    );
    assert.equal(after.s1.name, 'kept', 'assignment does not touch the name');
    assert.equal(after.s1.starred, 1, 'assignment does not touch the star');
    assert.equal(after.s1.projectId, 'p1');
    assert.equal(after.s3.projectId, 'p1', "copy creates the fork's row");
    assert.equal(after.s2.projectId, null, 'move clears the temporary id');
    assert.equal(after.s4.projectId, 'p1');
    assert.equal(after.s4.trackId, 't1');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Regression: a DB migrated to db_version 5 by a parallel branch (different
// v4/v5 migrations, extra columns, no fileMtime) skips this branch's
// version-numbered migrations entirely. Startup must still add fileMtime and
// clear the stale cache instead of crashing at prepare().
test('foreign higher-version database is reconciled, not crashed', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-foreign-'));
  try {
    const seed = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      db.exec(\`CREATE TABLE session_cache (
        sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
        summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
        messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT,
        parentSessionId TEXT, agentId TEXT, subagentType TEXT,
        description TEXT, runtime TEXT DEFAULT 'claude', sessionFile TEXT
      )\`);
      db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
      db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '5')").run();
      db.prepare("INSERT INTO session_cache (sessionId, folder, modified) VALUES ('s1', 'f1', '2026-01-01T00:00:00Z')").run();
      db.prepare("INSERT INTO cache_meta (folder, indexMtimeMs) VALUES ('f1', 123)").run();
    `,
      dir,
    );
    assert.equal(seed.status, 0, seed.stderr);

    const r = loadDbModule(dir);
    assert.equal(r.status, 0, r.stderr);

    const state = inspectDb(dir);
    assert.ok(state.cols.includes('fileMtime'), 'fileMtime column added');
    assert.equal(state.cacheCount, 0, 'stale cache cleared for re-index');
    assert.equal(state.metaCount, 0, 'folder index gate cleared for re-index');
    assert.equal(state.version, '5', 'foreign db_version not downgraded');
    for (const col of ['parentSessionId', 'agentId', 'subagentType']) {
      assert.ok(state.cols.includes(col), `foreign column ${col} preserved`);
    }
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// Adding the harness/sessionFile columns must not cost an existing user their
// index. Unlike fileMtime — which changed what `modified` meant and therefore
// had to wipe the cache — these are purely additive: every pre-existing row is
// a Claude session, which is what the NOT NULL DEFAULT says.
test('runtime/sessionFile are added without dropping cached rows', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-harness-'));
  try {
    // A realistic pre-upgrade DB: current schema through fileMtime, no harness.
    const seed = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      db.exec(\`CREATE TABLE session_cache (
        sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
        summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
        messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT, fileMtime TEXT
      )\`);
      db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
      db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '4')").run();
      db.prepare(\`INSERT INTO session_cache (sessionId, folder, projectPath, summary, modified, fileMtime)
        VALUES ('old-1', '-Users-me-proj', '/Users/me/proj', 'hello', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z')\`).run();
      db.prepare("INSERT INTO cache_meta (folder, indexMtimeMs) VALUES ('-Users-me-proj', 123)").run();
    `,
      dir,
    );
    assert.equal(seed.status, 0, seed.stderr);

    const r = loadDbModule(dir);
    assert.equal(r.status, 0, r.stderr);

    const row = JSON.parse(
      runInElectronNode(
        `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      console.log(JSON.stringify({
        row: db.prepare("SELECT * FROM session_cache WHERE sessionId = 'old-1'").get(),
        cacheCount: db.prepare('SELECT COUNT(*) c FROM session_cache').get().c,
        metaCount: db.prepare('SELECT COUNT(*) c FROM cache_meta').get().c,
      }));
    `,
        dir,
      )
        .stdout.trim()
        .split('\n')
        .pop(),
    );

    assert.equal(row.cacheCount, 1, 'no re-index forced');
    assert.equal(row.metaCount, 1, 'folder index gate kept');
    assert.equal(row.row.runtime, 'claude', 'existing rows backfill to claude');
    assert.equal(row.row.sessionFile, null, 'sessionFile left null, path is reconstructed');
    assert.equal(row.row.summary, 'hello', 'row content untouched');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// A DB that already carries runtime/sessionFile from a parallel branch must be
// adopted as-is, not shadowed by a second pair of columns meaning the same
// thing. This is the shape of the author's real database.
test('a pre-existing runtime column is adopted, not duplicated', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-adopt-'));
  try {
    const seed = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      db.exec(\`CREATE TABLE session_cache (
        sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
        summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
        messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT,
        parentSessionId TEXT, agentId TEXT, subagentType TEXT, description TEXT,
        runtime TEXT DEFAULT 'claude', sessionFile TEXT, fileMtime TEXT
      )\`);
      db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
      db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '5')").run();
      db.prepare(\`INSERT INTO session_cache (sessionId, folder, summary, modified, fileMtime, runtime)
        VALUES ('old-1', '-Users-me-proj', 'hello', '2026-01-01T00:00:00Z', '2026-01-01T00:00:00Z', 'claude')\`).run();
    `,
      dir,
    );
    assert.equal(seed.status, 0, seed.stderr);

    const r = loadDbModule(dir);
    assert.equal(r.status, 0, r.stderr);

    const state = inspectDb(dir);
    assert.ok(!state.cols.includes('harness'), 'no duplicate column added alongside runtime');
    assert.equal(state.cols.filter((c) => c === 'runtime').length, 1, 'runtime not re-added');
    assert.equal(state.cacheCount, 1, 'rows kept');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

for (const version of [4, 12]) {
  test(`incremental columns upgrade a version-${version} database without losing metadata or search`, () => {
    const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-incremental-'));
    try {
      const seed = runInElectronNode(
        `
        const Database = require('better-sqlite3');
        const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
        db.exec(\`CREATE TABLE session_cache (
          sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
          summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
          messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT, fileMtime TEXT,
          runtime TEXT DEFAULT 'claude', sessionFile TEXT
        )\`);
        db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
        db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
        db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', ?)").run('${version}');
        db.prepare(\`INSERT INTO session_cache (sessionId, folder, summary, runtime, sessionFile)
          VALUES ('kept', 'codex/day', 'Existing session', 'codex', '/original/rollout.jsonl')\`).run();
        db.prepare("INSERT INTO cache_meta VALUES ('codex/day', NULL, 123)").run();
        db.prepare("INSERT INTO cache_meta VALUES ('-tmp-project', '/tmp/project', 456)").run();
        // A partial migration from another branch must be adopted too.
        if (${version} > 4) {
          db.exec('ALTER TABLE session_cache ADD COLUMN customTitle TEXT');
          db.prepare("UPDATE session_cache SET customTitle = 'Existing custom title'").run();
        }
        db.exec('CREATE TABLE session_meta (sessionId TEXT PRIMARY KEY, name TEXT, starred INTEGER DEFAULT 0, archived INTEGER DEFAULT 0)');
        db.prepare("INSERT INTO session_meta VALUES ('kept', 'My name', 1, 1)").run();
        db.exec(\`CREATE VIRTUAL TABLE search_fts USING fts5(title, body, tokenize='trigram case_sensitive 0')\`);
        db.exec('CREATE TABLE search_map (rowid INTEGER PRIMARY KEY, id TEXT NOT NULL, type TEXT NOT NULL, folder TEXT)');
        db.prepare("INSERT INTO search_map VALUES (1, 'kept', 'session', 'codex/day')").run();
        db.prepare("INSERT INTO search_fts(rowid, title, body) VALUES (1, 'Existing session', 'searchable history')").run();
        db.close();
      `,
        dir,
      );
      assert.equal(seed.status, 0, seed.stderr);
      // Upgrade, then reopen again to check reconciliation is idempotent.
      assert.equal(loadDbModule(dir).status, 0);
      const result = runInElectronNode(
        `
        const api = require(${JSON.stringify(srcPaths.file('db'))});
        const row = api.getCachedSession('kept');
        console.log(JSON.stringify({row, meta:api.getMeta('kept'),
          folder:api.getFolderMeta('codex/day'), claudeFolder:api.getFolderMeta('-tmp-project'),
          hits:api.searchByType('session','searchable'),
          version:api.getSetting('db_version')}));
      `,
        dir,
      );
      assert.equal(result.status, 0, result.stderr);
      const state = JSON.parse(result.stdout.trim().split('\n').pop());
      assert.equal(state.row.runtime, 'codex');
      assert.equal(state.row.sessionFile, '/original/rollout.jsonl');
      assert.equal(state.row.indexedBytes, 0);
      for (const col of ['textContent', 'headHash', 'firstTimestamp', 'lastTimestamp']) assert.equal(state.row[col], null);
      assert.equal(state.row.customTitle, version > 4 ? 'Existing custom title' : null);
      assert.equal(state.meta.name, 'My name');
      assert.equal(state.meta.starred, 1);
      assert.equal(state.meta.archived, 1);
      // The one-time Codex date fix clears Codex folders' index state so their
      // transcripts are read again. Every other folder keeps its own.
      assert.equal(state.folder, null);
      assert.equal(state.claudeFolder.indexMtimeMs, 456);
      assert.equal(state.hits[0].id, 'kept');
      assert.equal(state.version, version);
    } finally {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  });
}

// The first and last texts of each transcript (headTexts, tailTexts) are new
// columns: an older cache keeps its rows, and the transcripts of the rows
// without them are read once more, from the start, by the next pass.
test('message windows are added to an older session cache, whose transcripts are read once more', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-windows-'));
  try {
    const seed = runInElectronNode(
      `
      const Database = require('better-sqlite3');
      const db = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
      db.exec(\`CREATE TABLE session_cache (
        sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT,
        summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT,
        messageCount INTEGER DEFAULT 0, slug TEXT, aiTitle TEXT, fileMtime TEXT,
        runtime TEXT DEFAULT 'claude', sessionFile TEXT, customTitle TEXT, textContent TEXT,
        headHash TEXT, indexedBytes INTEGER DEFAULT 0, firstTimestamp TEXT, lastTimestamp TEXT
      )\`);
      db.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
      db.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
      db.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '4')").run();
      db.prepare(\`INSERT INTO session_cache (sessionId, folder, projectPath, summary, fileMtime, textContent, headHash, indexedBytes)
        VALUES ('old', '-Users-demo-project', '/Users/demo/project', 'Old question', '2026-01-01T00:00:00.000Z',
        'Old question', 'v3:abc', 42)\`).run();
      db.prepare("INSERT INTO cache_meta VALUES ('-Users-demo-project', '/Users/demo/project', 123)").run();
      db.prepare("INSERT INTO cache_meta VALUES ('-Users-demo-empty', '/Users/demo/empty', 456)").run();
      db.close();
    `,
      dir,
    );
    assert.equal(seed.status, 0, seed.stderr);

    assert.equal(loadDbModule(dir).status, 0);
    const state = inspectDb(dir);
    assert.ok(state.cols.includes('headTexts'), 'headTexts added');
    assert.ok(state.cols.includes('tailTexts'), 'tailTexts added');
    assert.equal(state.cacheCount, 1, 'rows kept');
    assert.equal(state.metaCount, 2, 'folders kept');

    const result = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      let db = require(${JSON.stringify(srcPaths.file('db'))});
      const old = db.getCachedSession('old');
      assert.equal(old.summary, 'Old question');
      assert.equal(old.textContent, 'Old question');
      assert.equal(old.headTexts, null);
      assert.equal(old.fileMtime, null, 'the row is read again whatever its transcript says');
      assert.equal(db.getFolderMeta('-Users-demo-project').indexMtimeMs, 0, 'its folder is planned again');
      assert.equal(db.getFolderMeta('-Users-demo-project').projectPath, '/Users/demo/project');
      assert.equal(db.getFolderMeta('-Users-demo-empty').indexMtimeMs, 456, 'a folder without such rows keeps its gate');

      // The new read writes both windows, and the reset is not done again.
      db.upsertCachedSessions([{ ...old, fileMtime: '2026-01-02T00:00:00.000Z',
        headTexts: JSON.stringify(['Old question']), tailTexts: JSON.stringify(['Old question', 'New answer']) }]);
      db.setFolderMeta('-Users-demo-project', '/Users/demo/project', 789);
      db.closeDb();
      delete require.cache[require.resolve(${JSON.stringify(srcPaths.file('db'))})];
      db = require(${JSON.stringify(srcPaths.file('db'))});
      const row = db.getCachedSession('old');
      assert.equal(row.fileMtime, '2026-01-02T00:00:00.000Z');
      assert.equal(row.headTexts, '["Old question"]');
      assert.equal(row.tailTexts, '["Old question","New answer"]');
      assert.equal(db.getFolderMeta('-Users-demo-project').indexMtimeMs, 789);
      assert.ok(!Object.hasOwn(db.getAllCached()[0], 'headTexts'), 'bulk queries must not load the windows');
      db.closeDb();
      console.log(JSON.stringify({ ok: true }));
    `,
      dir,
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('incremental refresh persists resume state and keeps Codex, search and displayed times intact', () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-refresh-'));
  try {
    const result = runInElectronNode(
      `
      const assert = require('node:assert/strict');
      const fs = require('fs');
      const path = require('path');
      const db = require(${JSON.stringify(srcPaths.file('db'))});
      const cache = require(${JSON.stringify(srcPaths.file('session-cache'))});
      const projectsDir = path.join(process.env.AXIBOARD_DATA_DIR, 'projects');
      const folder = 'project';
      const folderPath = path.join(projectsDir, folder);
      fs.mkdirSync(folderPath, {recursive:true});
      const file = path.join(folderPath, 'session.jsonl');
      const line = x => JSON.stringify(x) + '\\n';
      fs.writeFileSync(file,
        line({type:'user', cwd:'/project', message:'searchable question', timestamp:'2025-01-01T00:00:00Z'}) +
        line({type:'assistant', message:'x'.repeat(2 * 1024 * 1024), timestamp:'2025-01-02T00:00:00Z'}));
      db.upsertCachedSessions([{sessionId:'codex-session', folder:'codex/day', projectPath:'/codex',
        runtime:'codex', sessionFile:'/codex/rollout.jsonl', summary:'Codex question', firstPrompt:'Codex question',
        created:'2025-01-01T00:00:00Z', modified:'2025-01-01T00:00:00Z', fileMtime:'2025-01-01T00:00:00Z', messageCount:1}]);
      db.setName('session', 'My name');
      cache.init({PROJECTS_DIR:projectsDir, activeSessions:new Map(), getMainWindow:()=>null, log:console, db});
      cache.refreshFolder(folder);
      const first = db.getCachedSession('session');
      assert.equal(first.messageCount, 2);
      assert.equal(first.indexedBytes, fs.statSync(file).size);
      assert.equal(first.firstTimestamp, '2025-01-01T00:00:00Z');
      assert.equal(first.lastTimestamp, '2025-01-02T00:00:00Z');
      db.closeDb();
      delete require.cache[require.resolve(${JSON.stringify(srcPaths.file('db'))})];
      const reopened = require(${JSON.stringify(srcPaths.file('db'))});
      cache.init({PROJECTS_DIR:projectsDir, activeSessions:new Map(), getMainWindow:()=>null, log:console, db:reopened});
      fs.appendFileSync(file, line({type:'assistant', message:'appended answer', timestamp:'2025-01-03T00:00:00Z'}) +
        line({type:'ai-title', aiTitle:'Automatic title'}));
      const changedTime = new Date(Date.parse(first.fileMtime) + 1000);
      fs.utimesSync(file, changedTime, changedTime);
      const originalRead = fs.readSync;
      let bytes = 0;
      fs.readSync = function(...args) { const n = originalRead(...args); bytes += n; return n; };
      try { cache.refreshFolder(folder); } finally { fs.readSync = originalRead; }
      // Includes cwd derivation (one bounded chunk), hash validation and the appended records.
      assert.ok(bytes < 512 * 1024, 'refresh re-read the full transcript: ' + bytes);
      const row = reopened.getCachedSession('session');
      assert.equal(row.messageCount, 3);
      assert.equal(row.created, first.created);
      assert.equal(row.modified, '2025-01-03T00:00:00Z');
      assert.equal(row.fileMtime, changedTime.toISOString());
      assert.equal(row.sessionFile, file);
      assert.equal(row.runtime, 'claude');
      assert.equal(row.aiTitle, 'Automatic title');
      assert.ok(row.textContent.includes('searchable question'));
      assert.ok(row.textContent.includes('appended answer'));
      assert.equal(reopened.getMeta('session').name, 'My name');
      assert.equal(reopened.searchByType('session','appended answer')[0].id, 'session');
      const all = reopened.getAllCached();
      assert.equal(all.length, 2);
      for (const item of all) {
        assert.ok(!Object.hasOwn(item, 'textContent'), 'bulk queries must not load parser text');
        assert.ok(!Object.hasOwn(item, 'headHash'));
      }
      assert.equal(all.find(r=>r.sessionId==='codex-session').sessionFile, '/codex/rollout.jsonl');
      const projects = cache.buildProjectsFromCache(false);
      assert.equal(projects.find(p=>p.projectPath==='/codex').sessions[0].runtime, 'codex');
      const visible = projects.find(p=>p.projectPath==='/project').sessions[0];
      assert.equal(visible.modified, row.modified);
      assert.equal(visible.name, 'My name');
      console.log(JSON.stringify({bytesRead:bytes, messageCount:row.messageCount}));
      reopened.closeDb();
    `,
      dir,
    );
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
