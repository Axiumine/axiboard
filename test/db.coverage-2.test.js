// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of db.ts, each scenario under Electron-as-Node (better-sqlite3 is built for its ABI) with a data folder of its own: the
// home folder as the default data folder, startup when the database refuses what the migrations ask, a database that lacks the
// column of the AI title, values the tables can hold in more than one shape, and the calls that find nothing.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_DIR = path.join(__dirname, '..');
const DB = JSON.stringify(srcPaths.file('db'));

/** Runs `code` in a child with a data folder of its own (or the home folder when `home` is set, with no data folder given). */
function runInElectronNode(code, { home = false } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-cov2-'));
  const env = { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir };
  if (home) {
    delete env.AXIBOARD_DATA_DIR;
    env.HOME = dir;
  }
  try {
    const result = spawnSync(require('electron'), ['-e', `const assert = require('node:assert/strict');\n${code}`], { cwd: APP_DIR, env, encoding: 'utf8' });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('without a data folder given, the database is in .axiboard in the home folder, and one that cannot be closed is left open without a failure', () => {
  runInElectronNode(
    `
    const path = require('node:path');
    const Database = require('better-sqlite3');
    const db = require(${DB});
    assert.equal(db.DATA_DIR, path.join(process.env.HOME, '.axiboard'));
    assert.equal(require('node:fs').existsSync(path.join(db.DATA_DIR, 'axiboard.db')), true);
    Database.prototype.close = () => { throw new Error('busy'); };
    assert.doesNotThrow(() => db.closeDb());
    assert.equal(db.getSetting('global').permissionMode, 'bypassPermissions', 'still open');
  `,
    { home: true },
  );
});

test('a start where the database refuses to clear the cache or to say its version still ends with the cache cleared and the version kept', () => {
  runInElectronNode(`
    const Database = require('better-sqlite3');
    const exec = Database.prototype.exec;
    const prepare = Database.prototype.prepare;
    const refused = /^(DELETE FROM session_cache|DELETE FROM cache_meta|DROP TABLE IF EXISTS search_fts)$/;
    Database.prototype.exec = function (sql) { if (refused.test(sql)) throw new Error('database is locked'); return exec.call(this, sql); };
    Database.prototype.prepare = function (sql) { if (/^SELECT value FROM settings WHERE key = 'db_version'$/.test(sql)) throw new Error('no settings'); return prepare.call(this, sql); };
    const db = require(${DB});
    Database.prototype.exec = exec;
    Database.prototype.prepare = prepare;
    assert.equal(db.getSetting('db_version'), 4);
    assert.equal(db.isCachePopulated(), false);
    db.closeDb();
  `);
});

test('a database of a newer build that has no AI title column gets it back, and keeps its version', () => {
  runInElectronNode(`
    const path = require('node:path');
    const Database = require('better-sqlite3');
    const seed = new Database(path.join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
    seed.exec("CREATE TABLE session_cache (sessionId TEXT PRIMARY KEY, folder TEXT NOT NULL, projectPath TEXT, summary TEXT, firstPrompt TEXT, created TEXT, modified TEXT, messageCount INTEGER DEFAULT 0, slug TEXT, runtime TEXT DEFAULT 'claude', sessionFile TEXT)");
    seed.exec('CREATE TABLE cache_meta (folder TEXT PRIMARY KEY, projectPath TEXT, indexMtimeMs REAL)');
    seed.exec('CREATE TABLE settings (key TEXT PRIMARY KEY, value TEXT)');
    seed.prepare("INSERT INTO settings (key, value) VALUES ('db_version', '5')").run();
    seed.close();
    const db = require(${DB});
    const columns = db.database.prepare('PRAGMA table_info(session_cache)').all().map(column => column.name);
    assert.ok(columns.includes('aiTitle') && columns.includes('fileMtime'));
    assert.equal(db.getSetting('db_version'), 5);
    db.closeDb();
  `);
});

test('what the tables hold in another shape: a setting that is not JSON, a project with everything set, a schedule without its config', () => {
  runInElectronNode(`
    const db = require(${DB});
    db.database.prepare('INSERT INTO settings (key, value) VALUES (?, ?)').run('raw', 'not json {');
    assert.equal(db.getSetting('raw'), 'not json {');

    db.setArchived('s1', true);
    assert.equal(db.getMeta('s1').archived, 1);
    db.setArchived('s1', false);
    assert.equal(db.getMeta('s1').archived, 0);

    const stamp = '2026-01-01T00:00:00Z';
    assert.equal(db.getProject('nobody'), null);
    db.insertProject({ id: 'p1', name: 'Full', slug: 'full', root: '/full', status: 'archived', sharedBranch: false, branchName: 'dev', created: stamp, modified: stamp });
    const full = db.getProject('p1');
    assert.deepEqual([full.status, full.sharedBranch, full.branchName], ['archived', 0, 'dev']);
    assert.equal(db.updateProject('p1', { sharedBranch: true, starred: false, icon: undefined, name: 'Renamed' }), 1);
    assert.equal(db.updateProject('p1', { starred: true, sharedBranch: false }), 1);
    const after = db.getProject('p1');
    assert.deepEqual([after.name, after.sharedBranch, after.starred, after.icon], ['Renamed', 0, 1, null]);

    db.insertSchedule({ id: 'a', name: 'Full', projectId: 'p1', cwd: '/full', prompt: 'Do', every: 'day', cli: 'codex', enabled: false, catchUp: true, created: stamp });
    db.insertSchedule({ id: 'b', name: 'Bare', prompt: 'Do', every: 'hour', created: stamp });
    const [a, b] = ['a', 'b'].map(id => db.getSchedule(id));
    assert.deepEqual([a.cli, a.enabled, a.catchUp], ['codex', 0, 1]);
    assert.deepEqual([b.cli, b.enabled, b.catchUp], [null, 1, 0]);
    db.database.prepare("UPDATE schedules SET sessionConfig = '' WHERE id = 'b'").run();
    assert.deepEqual(db.getSchedule('b').sessionConfig, {});
    assert.equal(db.getSchedule('nobody'), null);
    assert.equal(db.updateSchedule('a', { sessionConfig: null, enabled: true, catchUp: false }), 1);
    assert.equal(db.updateSchedule('b', { sessionConfig: { claude: { chrome: true } }, enabled: false, catchUp: true }), 1);
    assert.deepEqual(db.getSchedule('a').sessionConfig, {});
    assert.deepEqual(db.getSchedule('b').sessionConfig, { claude: { chrome: true } });
    assert.throws(() => db.importLegacySchedule({ id: 'c', name: 'Imported', prompt: 'Do', every: 'day', created: stamp }), /needs a source file/);
    db.closeDb();
  `);
});

test('the calls that find nothing or take nothing: a track, a window of messages, a plan entry, a body search and a nested transaction', () => {
  runInElectronNode(`
    const db = require(${DB});
    assert.deepEqual(db.deleteTrack('nobody'), []);
    assert.deepEqual(db.getMessageWindows([]), []);
    assert.equal(db.updatePlanEntry('nobody', {}), 0);
    assert.equal(db.updatePlanEntry('nobody', { text: undefined, done: 1 }), 0);

    db.upsertSearchEntries([{ id: 'bare', type: 'note' }]);
    assert.deepEqual(db.searchByType('note', 'bare'), []);
    assert.deepEqual(db.searchSessionBodyIds(null), []);
    assert.deepEqual(db.searchSessionBodyIds('ab'), []);
    assert.equal(db.matchSessionBodyIds('abc\\u0000def'), null, 'the index refuses it');
    assert.deepEqual(db.searchSessionBodyIds('abc\\u0000def'), []);

    db.insertPlanLink({ projectId: 'p', file: 'plan.md', itemText: 'one', sessionId: 's', kind: 'plan' });
    db.insertPlanLink({ projectId: 'p', file: 'plan.md', itemText: 'two', sessionId: 's', kind: 'plan', at: '2026-01-01T00:00:00Z', entryId: 'e1' });
    const links = db.listPlanLinks('p');
    const linkOf = text => links.find(link => link.itemText === text);
    assert.deepEqual([linkOf('one').entryId, linkOf('two').entryId, linkOf('two').at], [null, 'e1', '2026-01-01T00:00:00Z']);
    assert.ok(linkOf('one').at, 'the time is now when none is given');
    db.savePlanDoc({ projectId: 'p', body: 'text', revision: 1, updatedAt: null, updatedBy: null });
    assert.equal(db.listPlanDocRevisions('p', 5).length, 1);
    assert.equal(db.planTransaction(() => db.planTransaction(() => 'inner')), 'inner');

    db.setSessionAssignment('s1', 'p1', null);
    db.setSessionAssignment('s2', null, 't1');
    db.setSessionAssignment('s3');
    assert.equal(db.copySessionAssignment('s1', 'c1'), true);
    assert.equal(db.copySessionAssignment('s2', 'c2'), true);
    assert.equal(db.copySessionAssignment('s3', 'c3'), false);
    assert.deepEqual([db.getMeta('c1').projectId, db.getMeta('c1').trackId, db.getMeta('c2').projectId, db.getMeta('c2').trackId], ['p1', null, null, 't1']);
    db.closeDb();
    const warned = [];
    console.warn = (...args) => warned.push(args);
    assert.deepEqual(db.searchSessionBodyIds('abcdef'), []);
    assert.equal(warned.length, 1, 'a database that is closed is said, not taken for a refused query');
  `);
});

test('a module that gives nothing to import is left empty by the loader, as long as no star needs its tints', () => {
  runInElectronNode(`
    const Module = require('node:module');
    const load = Module._load;
    Module._load = function (request, ...rest) {
      return request.endsWith('shared/src/star-tints') ? undefined : load.call(this, request, ...rest);
    };
    const db = require(${DB});
    Module._load = load;
    db.setSetting('looked', { at: 'once' });
    assert.deepEqual(db.getSetting('looked'), { at: 'once' });
    db.closeDb();
  `);
});
