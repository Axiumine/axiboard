// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The move of a project's plan files into the database (plan-migration.ts):
// backup first, then the database, then the files; the files a session still
// writes afterwards; the export back to Markdown.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const crypto = require('crypto');

const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));
const { createPlanMigration, readTracker, readTodos } = require(srcPaths.file('src/main/plan-migration'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

function clock(start = Date.parse('2026-12-12T10:00:00.000Z')) {
  let t = start;
  return () => new Date(t++).toISOString();
}

function counter(prefix = 'e') {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function setup() {
  const projects = [];
  const links = [];
  const db = makeMemoryPlanDb({ projects: () => projects, links: () => links });
  db.getProject = (id) => projects.find(p => p.id === id) || null;
  db.listProjects = () => projects.map(p => ({ ...p }));
  const store = createPlanStore({ db, now: clock(), newId: counter() });
  return { db, store, projects, links };
}

function tmpDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plan-migration-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

test('readTracker and readTodos keep what is not a phase, an item or a todo as notes', () => {
  const tracker = readTracker('# Demo plan tracker\n\n- [ ] before any phase\n## Phase 1: A\nSome words\n- [x] Done\n  - [ ] nested\n### Details\n## [x] Phase 2: B\n');
  assert.deepEqual(tracker.phases, [
    { text: 'Phase 1: A', done: null, items: [{ text: 'Done', done: true }, { text: 'nested', done: false }] },
    { text: 'Phase 2: B', done: true, items: [] },
  ]);
  assert.deepEqual(tracker.notes, ['- [ ] before any phase', 'Some words', '### Details']);
  const flat = readTracker('- [x] First\n  - [ ] under it\n- [ ] Second\r\n');
  assert.deepEqual(flat.phases, [
    { text: 'First', done: true, items: [{ text: 'under it', done: false }] },
    { text: 'Second', done: false, items: [] },
  ]);
  assert.deepEqual(readTodos('# Demo todos\n\n- [ ] One\n## Later\n* [X] Two\n').todos, [{ text: 'One', done: false }, { text: 'Two', done: true }]);
  assert.deepEqual(readTodos('# Demo todos\n\n- [ ] One\n## Later\n').notes, ['## Later']);
});

function migrationSetup(t, files = {}) {
  const env = setup();
  const root = tmpDir(t);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  env.projects.push({ id: 'p', name: 'Demo', root, planStore: 'files' });
  const stragglers = [];
  env.migration = createPlanMigration({
    db: env.db, store: env.store, now: () => '2026-12-12T10:00:00.000Z', log: { info() {}, error() {} },
    onStraggler: (id, info) => stragglers.push([id, info]),
  });
  return { ...env, root, stragglers };
}

const sha = (data) => crypto.createHash('sha256').update(data).digest('hex');

test('the move: backup first, then the database, then the files go', (t) => {
  const plan = '# Demo plan\n\nBuild it.\n';
  const tracker = '# Demo plan tracker\n\nA note\n\n## Phase 1: Build\n- [x] Tables\n- [ ] Store\n\n## Phase 2: Ship\n';
  const todos = '# Demo todos\n\n- [ ] Icon\n- [x] Name\r\n';
  const { migration, store, db, root, projects } = migrationSetup(t, { 'plan.md': plan, 'plan-tracker.md': tracker, 'todos.md': todos });
  const result = migration.migrateProject(projects[0]);
  assert.equal(result.ok, true);
  assert.equal(result.migrated, true);
  const backup = path.join(root, '.axiboard-backup', 'plan-files-2026-12-12');
  assert.equal(result.backupDir, backup);
  assert.equal(fs.readFileSync(path.join(backup, 'plan.md'), 'utf8'), plan);
  assert.equal(fs.readFileSync(path.join(backup, 'plan-tracker.md'), 'utf8'), tracker);
  assert.equal(fs.readFileSync(path.join(backup, 'todos.md'), 'utf8'), todos);
  assert.match(fs.readFileSync(path.join(backup, 'README.md'), 'utf8'), /go back to Axiboard 1\.4/);
  for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(root, name)), false, name);
  assert.equal(projects[0].planStore, 'db');
  const shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases.map(p => [p.title, p.items.map(i => [i.text, i.done])]), [
    ['Phase 1: Build', [['Tables', true], ['Store', false]]],
    ['Phase 2: Ship', []],
  ]);
  assert.deepEqual(shot.todos.map(t => [t.text, t.done]), [['Icon', false], ['Name', true]]);
  assert.equal(shot.body, '# Demo plan\n\nBuild it.\n\n## Notes moved from plan-tracker.md (2026-12-12)\n\nA note\n');
  const imports = db.listPlanImports('p');
  assert.deepEqual(imports.map(i => [i.file, i.kind, i.sha256, i.content]), [
    ['plan.md', 'migration', sha(plan), plan],
    ['plan-tracker.md', 'migration', sha(tracker), tracker],
    ['todos.md', 'migration', sha(todos), todos],
  ]);
  assert.equal(imports[0].revision, shot.revision);
  assert.equal(migration.backupDir('p'), backup);
  // Run again: nothing more happens.
  assert.deepEqual(migration.migrateProject(projects[0]), { ok: true, migrated: false, backupDir: null });
});

test('a project without plan files, or whose folder is not there, is handled', (t) => {
  const { migration, projects, root } = migrationSetup(t);
  assert.deepEqual(migration.migrateProject(projects[0]), { ok: true, migrated: true, backupDir: null });
  assert.equal(projects[0].planStore, 'db');
  assert.equal(fs.existsSync(path.join(root, '.axiboard-backup')), false);
  projects.push({ id: 'q', name: 'Gone', root: path.join(root, 'not-mounted'), planStore: 'files' });
  assert.deepEqual(migration.migrateProject(projects[1]), { ok: false, retry: true });
  assert.equal(projects[1].planStore, 'files');
});

test('a failed move deletes nothing and keeps the error for the page', (t) => {
  const { migration, projects, root, store } = migrationSetup(t, { 'todos.md': '- [ ] One\n' });
  // The backup folder cannot be made: a file has its name.
  fs.writeFileSync(path.join(root, '.axiboard-backup'), 'in the way');
  const result = migration.migrateProject(projects[0]);
  assert.equal(result.ok, false);
  assert.ok(result.error);
  assert.equal(migration.errorOf('p'), result.error);
  assert.equal(projects[0].planStore, 'files');
  assert.equal(fs.readFileSync(path.join(root, 'todos.md'), 'utf8'), '- [ ] One\n');
  assert.deepEqual(store.snapshot('p').todos, []);
  fs.rmSync(path.join(root, '.axiboard-backup'));
  assert.equal(migration.migrateProject(projects[0]).ok, true);
  assert.equal(migration.errorOf('p'), null);
  assert.deepEqual(store.snapshot('p').todos.map(t => t.text), ['One']);
});

test('a crash between the import and the delete: the next look deletes the file it already read', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] One\n' });
  const unlink = fs.unlinkSync;
  fs.unlinkSync = () => { throw new Error('crash'); };
  try { migration.migrateProject(projects[0]); } finally { fs.unlinkSync = unlink; }
  assert.equal(projects[0].planStore, 'db');
  assert.equal(fs.existsSync(path.join(root, 'todos.md')), true);
  migration.migrateAll();
  assert.equal(fs.existsSync(path.join(root, 'todos.md')), false);
  assert.equal(fs.existsSync(path.join(root, '.axiboard-backup', 'stragglers')), false, 'not read as new');
});

test('stragglers: new entries and ticks are added, none deleted, and the file is put away', (t) => {
  const { migration, projects, root, store, links, stragglers } = migrationSetup(t, {
    'plan-tracker.md': '## Phase 1: Build\n- [ ] Tables\n- [ ] Store\n',
    'todos.md': '- [ ] Icon\n- [ ] Name\n',
  });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'plan-tracker.md'), '## Phase 1: Build\n- [x] Tables\n\n## Phase 2: Ship\n- [ ] Release\n');
  fs.writeFileSync(path.join(root, 'todos.md'), '- [x] Icon\n- [ ] Docs\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'plan-tracker.md', 'old-session'), { imported: true });
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', 'old-session'), { imported: true });
  const shot = store.snapshot('p');
  assert.deepEqual(shot.plan.phases.map(p => [p.title, p.items.map(i => [i.text, i.done])]), [
    ['Phase 1: Build', [['Tables', true], ['Store', false]]],
    ['Phase 2: Ship', [['Release', false]]],
  ]);
  assert.deepEqual(shot.todos.map(t => [t.text, t.done]), [['Icon', true], ['Name', false], ['Docs', false]]);
  assert.deepEqual(links.map(l => [l.itemText, l.sessionId]), [['Tables', 'old-session'], ['Icon', 'old-session']]);
  assert.equal(fs.existsSync(path.join(root, 'todos.md')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, '.axiboard-backup', 'stragglers')).sort(), ['2026-12-12T10-00-00-000Z-plan-tracker.md', '2026-12-12T10-00-00-000Z-todos.md']);
  assert.deepEqual(stragglers, [['p', { file: 'plan-tracker.md', sessionId: 'old-session' }], ['p', { file: 'todos.md', sessionId: 'old-session' }]]);
});

test('a straggling plan.md replaces an untouched text, and waits for the user over a changed one', (t) => {
  const { migration, projects, root, store } = migrationSetup(t, { 'plan.md': '# Plan\n\nv1\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n\nv2 from an old session\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'plan.md', null), { imported: true });
  assert.equal(store.readText('p').body, '# Plan\n\nv2 from an old session\n');
  assert.equal(migration.pendingStraggler('p'), null);
  // The user changes the text; then an old session writes plan.md again.
  store.editText('p', { oldText: 'v2', newText: 'v3' });
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n\nv4 from the old session\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'plan.md', null), { imported: true, pending: true });
  assert.match(store.readText('p').body, /v3/);
  assert.equal(migration.pendingStraggler('p').content, '# Plan\n\nv4 from the old session\n');
  assert.equal(migration.resolveStraggler('p', 'use').ok, true);
  assert.equal(store.readText('p').body, '# Plan\n\nv4 from the old session\n');
  assert.equal(migration.pendingStraggler('p'), null);
  assert.match(migration.resolveStraggler('p', 'discard').error, /no plan\.md waiting/);
});

test('exportFiles writes the three files of 1.4 into the backup folder', (t) => {
  const { migration, projects, root, store } = migrationSetup(t);
  migration.migrateProject(projects[0]);
  store.editText('p', { body: '# Plan\n', baseRevision: 0 });
  store.applyOps('p', [{ op: 'add_phase', text: 'Phase 1', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'One', done: true }, { op: 'add_todo', text: 'Later' }]);
  const result = migration.exportFiles(projects[0]);
  assert.equal(result.ok, true);
  assert.equal(path.dirname(result.dir), path.join(root, '.axiboard-backup'));
  assert.equal(fs.readFileSync(path.join(result.dir, 'plan.md'), 'utf8'), '# Plan\n');
  assert.equal(fs.readFileSync(path.join(result.dir, 'plan-tracker.md'), 'utf8'), '# Demo plan tracker\n\n## Phase 1\n- [x] One\n');
  assert.equal(fs.readFileSync(path.join(result.dir, 'todos.md'), 'utf8'), '# Demo todos\n\n- [ ] Later\n');
});
