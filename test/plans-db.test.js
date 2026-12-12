// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { spawnSync } = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const APP_DIR = path.join(__dirname, '..');
// better-sqlite3 is built for Electron's ABI: db.js runs under Electron-as-Node.
const electronBin = require('electron');

function run(code, dataDir) {
  const r = spawnSync(electronBin, ['-e', code], {
    cwd: APP_DIR,
    env: { ...process.env, ELECTRON_RUN_AS_NODE: '1', AXIBOARD_DATA_DIR: dataDir },
    encoding: 'utf8',
  });
  assert.equal(r.status, 0, r.stderr);
  return JSON.parse(r.stdout.trim().split('\n').pop());
}

const dbPath = JSON.stringify(srcPaths.file('db.js'));

test('getSlugSessions lists the sessions with a slug, with their project filing and archive flag', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plans-db-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const rows = run(`
    const db = require(${dbPath});
    db.upsertCachedSessions([
      { sessionId: 's1', folder: 'f', projectPath: '/work/app', slug: 'brave-otter', created: '2026-01-31T00:00:00Z', modified: '2026-02-01T00:00:00Z' },
      { sessionId: 's2', folder: 'f', projectPath: '/work/site', slug: 'quiet-fox', modified: '2026-03-01T00:00:00Z' },
      { sessionId: 's3', folder: 'f', projectPath: '/work/none', slug: null, modified: '2026-03-01T00:00:00Z' },
      { sessionId: 's4', folder: 'f', projectPath: '/work/codex', slug: '', modified: '2026-03-01T00:00:00Z', runtime: 'codex' },
    ]);
    db.setArchived('s1', true);
    db.setSessionAssignment('s2', 'p-site', null);
    console.log(JSON.stringify(db.getSlugSessions().sort((a, b) => a.sessionId.localeCompare(b.sessionId))));
  `, dir);
  assert.deepEqual(rows, [
    { slug: 'brave-otter', sessionId: 's1', projectPath: '/work/app', created: '2026-01-31T00:00:00Z', modified: '2026-02-01T00:00:00Z', projectId: null, archived: true },
    { slug: 'quiet-fox', sessionId: 's2', projectPath: '/work/site', created: null, modified: '2026-03-01T00:00:00Z', projectId: 'p-site', archived: false },
  ]);
});

test('the plan tables: plan-store keeps its text, entries, imports and links in db.js', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plans-db-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storePath = JSON.stringify(srcPaths.file('src/main/plan-store'));
  const out = run(`
    const db = require(${dbPath});
    const { createPlanStore } = require(${storePath});
    db.insertProject({ id: 'p1', name: 'Demo', slug: 'demo', root: '/work/demo', status: 'active', sharedBranch: true, branchName: null, created: 'x', modified: 'x' });
    const before = db.getProject('p1').planStore;
    const store = createPlanStore({ db });
    const added = store.applyOps('p1', [
      { op: 'add_phase', text: 'Phase 1', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'One', done: true },
      { op: 'add_item', phase: 'a', text: 'Two' },
      { op: 'add_todo', text: 'Later' },
    ], 's1');
    const failed = store.applyOps('p1', [{ op: 'add_todo', text: 'rolled back' }, { op: 'delete', id: 'missing' }]);
    const shot = store.snapshot('p1');
    store.applyOps('p1', [{ op: 'move', id: shot.plan.phases[0].items[1].id, after: null }, { op: 'delete', id: shot.todos[0].id }]);
    const text1 = store.editText('p1', { body: '# Plan', baseRevision: 0 });
    const stale = store.editText('p1', { body: 'stale', baseRevision: 0 });
    for (let i = 0; i < 55; i++) store.editText('p1', { append: 'line ' + i });
    db.insertPlanImport({ projectId: 'p1', file: 'todos.md', kind: 'migration', importedAt: 'x', sha256: 'h', content: '- [ ] Later', backupPath: '/b/todos.md', revision: null });
    db.setProjectPlanStore('p1', 'db');
    const result = {
      before, after: db.getProject('p1').planStore, added: added.ok, failed: failed.ok,
      items: store.snapshot('p1').plan.phases[0].items.map(i => [i.text, i.done]),
      todos: store.snapshot('p1').todos.length,
      text1, stale: stale.conflict, revision: store.readText('p1').revision,
      kept: db.listPlanDocRevisions('p1', 100).length,
      links: db.listPlanLinks('p1').map(l => [l.itemText, l.sessionId, l.kind, !!l.entryId]),
      imports: db.listPlanImports('p1').map(i => [i.file, i.kind, i.backupPath]),
    };
    db.deleteProject('p1');
    result.gone = [db.getPlanDoc('p1'), db.listPlanEntries('p1').length, db.listPlanImports('p1').length, db.listPlanDocRevisions('p1', 5).length];
    console.log(JSON.stringify(result));
  `, dir);
  assert.deepEqual(out, {
    before: 'files', after: 'db', added: true, failed: false,
    items: [['Two', false], ['One', true]],
    todos: 0,
    text1: { ok: true, revision: 1, changed: true }, stale: true, revision: 56,
    kept: 50,
    links: [['One', 's1', 'ticked', true]],
    imports: [['todos.md', 'migration', '/b/todos.md']],
    gone: [null, 0, 0, 0],
  });
});
