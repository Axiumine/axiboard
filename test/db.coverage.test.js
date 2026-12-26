// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// db.ts: the session cache and search index, projects, plan imports, language servers, folders, tracks and
// schedules that the other database tests leave. better-sqlite3 is built for Electron's ABI, so each scenario runs
// under Electron-as-Node, with a data folder of its own.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('node:child_process');
const fs = require('node:fs');
const os = require('node:os');
const path = require('node:path');

const APP_DIR = path.join(__dirname, '..');
const DB = JSON.stringify(srcPaths.file('db'));

function runInElectronNode(code) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-db-cov-'));
  try {
    const result = spawnSync(require('electron'), ['-e', `const assert = require('node:assert/strict');\n${code}`], {
      cwd: APP_DIR,
      env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dir },
      encoding: 'utf8',
    });
    assert.equal(result.status, 0, result.stderr || result.stdout);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
}

test('the session cache says when it has sessions, takes an AI title for one runtime, and the search index drops a type or retitles an entry', () => {
  runInElectronNode(`
    const db = require(${DB});
    assert.equal(db.isCachePopulated(), false);
    db.upsertCachedSessions([{ sessionId: 's1', folder: '-a', projectPath: '/a', summary: 'one', runtime: 'claude' }]);
    assert.equal(db.isCachePopulated(), true);
    assert.equal(db.updateCachedAiTitle('s1', 'A title', 'claude'), 1);
    assert.equal(db.updateCachedAiTitle('s1', 'Other', 'codex'), 0, 'another runtime: nothing changes');
    assert.equal(db.getCachedSession('s1').aiTitle, 'A title');
    // The row everything but the indexer reads is the whole one without the session's text, which reaches megabytes.
    const { textContent, ...info } = db.getCachedSession('s1');
    assert.notEqual(textContent, undefined);
    assert.deepEqual(db.getCachedSessionInfo('s1'), info);
    assert.equal(db.getCachedSessionInfo('nobody'), null);

    db.upsertSearchEntries([
      { id: 'p1', type: 'plan', folder: null, title: 'Old title', body: 'plan body words' },
      { id: 'm1', type: 'memory', folder: null, title: 'Memory', body: 'plan body words too' },
    ]);
    assert.deepEqual(db.searchByType('plan', 'body words').map(hit => hit.id), ['p1']);
    db.updateSearchTitle('p1', 'plan', 'New title');
    assert.equal(db.searchByType('plan', 'New title', { titleOnly: true }).length, 1);
    assert.equal(db.searchByType('plan', 'Old title', { titleOnly: true }).length, 0);
    db.deleteSearchType('plan');
    assert.deepEqual(db.searchByType('plan', 'body words'), []);
    assert.deepEqual(db.searchByType('memory', 'body words').map(hit => hit.id), ['m1'], 'another type stays');
    db.closeDb();
    assert.deepEqual(db.searchByType('memory', 'body words'), [], 'a search that fails finds nothing');
    db.updateSearchTitle('m1', 'memory', 'Retitled');
  `);
});

test('a project is found by its slug, its plan imports and language servers are kept, and its folders and tracks change', () => {
  runInElectronNode(`
    const db = require(${DB});
    db.insertProject({ id: 'p1', name: 'Shop', slug: 'shop', root: '/shop', created: '2026-01-01T00:00:00Z', modified: '2026-01-01T00:00:00Z' });
    assert.equal(db.getProjectBySlug('shop').id, 'p1');
    assert.equal(db.getProjectBySlug('nobody'), null);

    const id = db.insertPlanImport({ projectId: 'p1', file: 'plan.md', kind: 'plan', importedAt: '2026-01-01T00:00:00Z', sha256: 'abc', content: 'text', backupPath: null, revision: 1 });
    assert.equal(db.updatePlanImport(id, {}), 0, 'an empty patch changes nothing');
    assert.equal(db.updatePlanImport(id, { kind: 'todos', backupPath: '/backup', revision: 4 }), 1);
    assert.equal(db.updatePlanImport(id, { backupPath: undefined, revision: null }), 1);
    const [row] = db.listPlanImports('p1');
    assert.deepEqual([row.kind, row.backupPath, row.revision], ['todos', null, null]);

    assert.equal(db.getProjectLspServers('p1'), null);
    assert.equal(db.setProjectLspServers('p1', { typescript: true }), 1);
    assert.deepEqual(db.getProjectLspServers('p1'), { typescript: true });
    assert.equal(db.getProjectLspServers('missing'), null);
    assert.equal(db.setProjectLspServers('p1', null), 1);
    assert.equal(db.getProjectLspServers('p1'), null);
    db.setProjectLspServers('p1', {});
    require('better-sqlite3');
    const Database = require('better-sqlite3');
    const raw = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
    raw.prepare('UPDATE projects SET lspServers = ? WHERE id = ?').run('{not json', 'p1');
    raw.close();
    assert.equal(db.getProjectLspServers('p1'), null, 'rubbish in the column is no choice');

    db.upsertProjectFolder({ projectId: 'p1', path: '/shop/a' });
    db.upsertProjectFolder({ projectId: 'p1', path: '/shop/b', mode: 'worktree', sourcePath: '/src', branch: 'x', sortOrder: 2 });
    assert.deepEqual(db.listProjectFolders('p1').map(f => f.path), ['/shop/a', '/shop/b']);
    db.deleteProjectFolder('p1', '/shop/a');
    assert.deepEqual(db.listProjectFolders('p1').map(f => f.path), ['/shop/b']);

    db.insertTrack({ id: 't1', projectId: 'p1', name: 'Track', created: '2026-01-01T00:00:00Z' });
    assert.equal(db.updateTrack('t1', { name: 'Renamed', status: 'archived' }), 1);
    assert.equal(db.listTracks('p1')[0].name, 'Renamed');
    assert.equal(db.updateTrack('t1', { notAColumn: 1 }), 0);
    db.closeDb();
  `);
});

test('the schedules of a project are listed, and a session that starts under a temporary id keeps its schedule link', () => {
  runInElectronNode(`
    const db = require(${DB});
    db.insertProject({ id: 'p1', name: 'Shop', slug: 'shop', root: '/shop', created: '2026-01-01T00:00:00Z', modified: '2026-01-01T00:00:00Z' });
    db.insertSchedule({ id: 'a', name: 'In project', projectId: 'p1', cwd: '/shop', prompt: 'Do', every: 'hour', created: '2026-01-01T00:00:00Z' });
    db.insertSchedule({ id: 'b', name: 'Elsewhere', cwd: '/other', prompt: 'Do', every: 'day', created: '2026-01-01T00:00:00Z' });
    assert.deepEqual(db.listSchedulesByProject('p1').map(s => s.id), ['a']);
    assert.deepEqual(db.listSchedulesByProject('none'), []);

    db.recordScheduleRun('a', 'tmp-1', '2026-02-01T10:00:00Z');
    assert.equal(db.getMeta('tmp-1').scheduleId, 'a');
    db.rekeyScheduleSession('tmp-1', 'real-1');
    assert.equal(db.getMeta('real-1').scheduleId, 'a');
    assert.equal(db.getMeta('real-1').scheduledAt, '2026-02-01T10:00:00Z');
    assert.equal(db.getMeta('tmp-1').scheduleId, 'a', 'neither of the two becomes one the user started');
    assert.equal(db.getSchedule('a').lastSessionId, 'real-1', 'the schedule follows the new id');
    db.rekeyScheduleSession('no-schedule', 'other-id');
    assert.equal(db.getMeta('other-id'), null);
    // The same when it forks: it moves with who launched it.
    db.rekeySessionLaunch('real-1', 'fork-1');
    assert.deepEqual([db.getMeta('fork-1').scheduleId, db.getMeta('fork-1').scheduledAt, db.getMeta('real-1').scheduleId], ['a', '2026-02-01T10:00:00Z', 'a']);
    assert.equal(db.getSchedule('a').lastSessionId, 'fork-1');
    db.closeDb();
  `);
});
