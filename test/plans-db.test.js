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
  const rows = run(
    `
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
  `,
    dir,
  );
  assert.deepEqual(rows, [
    { slug: 'brave-otter', sessionId: 's1', projectPath: '/work/app', created: '2026-01-31T00:00:00Z', modified: '2026-02-01T00:00:00Z', projectId: null, archived: true },
    { slug: 'quiet-fox', sessionId: 's2', projectPath: '/work/site', created: null, modified: '2026-03-01T00:00:00Z', projectId: 'p-site', archived: false },
  ]);
});

test('the plan tables: plan-store keeps its entries, imports, links and the text 1.6 kept in db.js', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plans-db-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const storePath = JSON.stringify(srcPaths.file('src/main/plan-store'));
  const out = run(
    `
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
    // The text 1.6 kept: written by it, now only emptied.
    for (let i = 1; i <= 55; i++) db.savePlanDoc({ projectId: 'p1', body: 'line ' + i, revision: i, updatedAt: 't', updatedBy: null });
    const cleared = store.clearText('p1');
    db.insertPlanImport({ projectId: 'p1', file: 'todos.md', kind: 'migration', importedAt: 'x', sha256: 'h', content: '- [ ] Later', backupPath: '/b/todos.md', revision: null });
    db.setProjectPlanStore('p1', 'db');
    const result = {
      before, after: db.getProject('p1').planStore, added: added.ok, failed: failed.ok,
      items: store.snapshot('p1').plan.phases[0].items.map(i => [i.text, i.done]),
      todos: store.snapshot('p1').todos.length,
      cleared, text: store.readText('p1'),
      kept: db.listPlanDocRevisions('p1', 100).length,
      links: db.listPlanLinks('p1').map(l => [l.itemText, l.sessionId, l.kind, !!l.entryId]),
      imports: db.listPlanImports('p1').map(i => [i.file, i.kind, i.backupPath]),
    };
    db.deleteProject('p1');
    result.gone = [db.getPlanDoc('p1'), db.listPlanEntries('p1').length, db.listPlanImports('p1').length, db.listPlanDocRevisions('p1', 5).length];
    console.log(JSON.stringify(result));
  `,
    dir,
  );
  assert.deepEqual(out, {
    before: 'files',
    after: 'db',
    added: true,
    failed: false,
    items: [
      ['Two', false],
      ['One', true],
    ],
    todos: 0,
    cleared: 56,
    text: { body: '', revision: 56 },
    kept: 50,
    links: [['One', 's1', 'ticked', true]],
    imports: [['todos.md', 'migration', '/b/todos.md']],
    gone: [null, 0, 0, 0],
  });
});

test('a database of 1.6 or 1.7 gets the archive once: what is done goes into it', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plans-db-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const old = `
    const Database = require('better-sqlite3');
    const raw = new Database(require('path').join(process.env.AXIBOARD_DATA_DIR, 'axiboard.db'));
    raw.exec(\`CREATE TABLE plan_entries (id TEXT PRIMARY KEY, projectId TEXT NOT NULL, kind TEXT NOT NULL, phaseId TEXT, position INTEGER NOT NULL DEFAULT 0,
      text TEXT NOT NULL, done INTEGER, createdAt TEXT NOT NULL, createdBy TEXT, updatedAt TEXT NOT NULL, updatedBy TEXT, deletedAt TEXT)\`);
    const add = raw.prepare("INSERT INTO plan_entries (id, projectId, kind, phaseId, position, text, done, createdAt, updatedAt, deletedAt) VALUES (?, 'p', ?, ?, 0, ?, ?, 't0', ?, ?)");
    for (const row of [
      ['ticked', 'phase', null, 'x', 1, 't1', null], ['open', 'phase', null, 'x', 0, 't1', null], ['empty', 'phase', null, 'x', null, 't1', null],
      ['all', 'phase', null, 'x', null, 't2', null], ['all-1', 'item', 'all', 'x', 1, 't1', null], ['all-2', 'item', 'all', 'x', 0, 't1', 'gone'],
      ['some', 'phase', null, 'x', null, 't1', null], ['some-1', 'item', 'some', 'x', 1, 't1', null], ['some-2', 'item', 'some', 'x', 0, 't1', null],
      ['todo-done', 'todo', null, 'x', 1, 't3', null], ['todo-open', 'todo', null, 'x', 0, 't1', null],
    ]) add.run(...row);
    raw.close();`;
  const archived = `const db = require(${dbPath}); const read = () => Object.fromEntries(db.listPlanEntries('p').filter(e => e.archivedAt).map(e => [e.id, e.archivedAt]));`;
  assert.deepEqual(run(`${old} ${archived} console.log(JSON.stringify(read()));`, dir), { all: 't2', ticked: 't1', 'todo-done': 't3' });
  // The next start changes nothing: a phase taken out of the archive by hand stays out.
  run(`${archived} db.updatePlanEntry('all', { archivedAt: null }); console.log('{}');`, dir);
  assert.deepEqual(run(`${archived} console.log(JSON.stringify(read()));`, dir), { ticked: 't1', 'todo-done': 't3' });
});
