// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The paths of src/main/plan-migration.ts that test/plan-migration.test.js leaves out: a backup folder of an earlier try, a
// plan text that meets another file of its name, a plan.md waiting that cannot go into the note, a straggler that cannot be
// renamed or looked at, the entries of a straggler that the plan has already, and which store a project is in.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));
const { createPlanMigration, BACKUP_DIR, NOTE_FILE, PLAN_FILES } = require(srcPaths.file('src/main/plan-migration'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

function clock(start = Date.parse('2026-12-12T10:00:00.000Z')) {
  let t = start;
  return () => new Date(t++).toISOString();
}

function counter(prefix = 'e') {
  let n = 0;
  return () => `${prefix}${++n}`;
}

function migrationSetup(t, files = {}) {
  const projects = [];
  const db = makeMemoryPlanDb({ projects: () => projects, links: () => [] });
  db.getProject = (id) => projects.find((p) => p.id === id) || null;
  db.listProjects = () => projects.map((p) => ({ ...p }));
  const store = createPlanStore({ db, now: clock(), newId: counter() });
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plan-migration-cov-'));
  t.after(() => {
    fs.chmodSync(root, 0o700);
    fs.rmSync(root, { recursive: true, force: true });
  });
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  projects.push({ id: 'p', name: 'Demo', root, planStore: 'files' });
  const errors = [];
  const migration = createPlanMigration({
    db,
    store,
    now: () => '2026-12-12T10:00:00.000Z',
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
  });
  return { db, store, projects, root, migration, errors };
}

test('a backup folder of an earlier try is used again when its copies are the same files, and a new one is made when they are not', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'plan.md': '# Plan\n\nBuild it.\n' });
  const first = path.join(root, '.axiboard-backup', 'plan-files-2026-12-12');
  fs.mkdirSync(first, { recursive: true });
  fs.writeFileSync(path.join(first, 'plan.md'), '# Plan\n\nBuild it.\n');
  assert.equal(migration.migrateProject(projects[0]).backupDir, first, 'the same copy is the same folder');

  const other = migrationSetup(t, { 'plan.md': '# Plan\n\nBuild it.\n' });
  const taken = path.join(other.root, '.axiboard-backup', 'plan-files-2026-12-12');
  fs.mkdirSync(taken, { recursive: true });
  fs.writeFileSync(path.join(taken, 'plan.md'), 'Another text.\n');
  assert.equal(other.migration.migrateProject(other.projects[0]).backupDir, `${taken}-2`);
});

test('a plan text that meets another file of its name goes under the next free name', (t) => {
  const { migration, projects, root, db } = migrationSetup(t);
  migration.migrateProject(projects[0]);
  db.savePlanDoc({ projectId: 'p', body: 'Kept text.\n', revision: 1, updatedAt: 't', updatedBy: null });
  const backup = path.join(root, '.axiboard-backup');
  fs.mkdirSync(backup, { recursive: true });
  fs.writeFileSync(path.join(backup, 'plan-text-2026-12-12.md'), 'Not the same text.\n');
  assert.equal(migration.retireText(projects[0]), true);
  assert.equal(fs.readFileSync(path.join(backup, 'plan-text-2026-12-12-2.md'), 'utf8'), 'Kept text.\n');
  assert.equal(fs.readFileSync(path.join(backup, 'plan-text-2026-12-12.md'), 'utf8'), 'Not the same text.\n');
});

test('a plan.md waiting that cannot go into the note is said, and stays waiting', (t) => {
  const { migration, projects, root, db, errors } = migrationSetup(t);
  migration.migrateProject(projects[0]);
  db.insertPlanImport({ projectId: 'p', file: 'plan.md', kind: 'pending', importedAt: '2026-12-11T09:30:00.000Z', sha256: 'x', content: 'Waiting.\n', backupPath: null, revision: null });
  fs.mkdirSync(path.join(root, 'note.md'));
  migration.migrateAll();
  assert.match(errors.join('\n'), /could not move a plan\.md of Demo into its note/);
  assert.deepEqual(
    db.listPlanImports('p').map((row) => row.kind),
    ['pending'],
  );
});

test('a straggler that cannot be renamed is copied, then deleted', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'plan-tracker.md': '## P\n- [ ] one\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'plan-tracker.md'), '## P\n- [ ] one\n- [ ] two\n');
  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith('plan-tracker.md')) throw Object.assign(new Error('EXDEV'), { code: 'EXDEV' });
    return rename(from, to);
  });
  assert.deepEqual(migration.importStraggler(projects[0], 'plan-tracker.md', null), { imported: true });
  assert.equal(fs.existsSync(path.join(root, 'plan-tracker.md')), false);
  const away = fs.readdirSync(path.join(root, '.axiboard-backup', 'stragglers'));
  assert.equal(away.length, 1);
  assert.equal(fs.readFileSync(path.join(root, '.axiboard-backup', 'stragglers', away[0]), 'utf8'), '## P\n- [ ] one\n- [ ] two\n');
});

test('a folder that cannot be looked into is an error for the straggler, not a missing file', { skip: process.getuid?.() === 0 && 'root can look into any folder' }, (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  migration.migrateProject(projects[0]);
  fs.chmodSync(root, 0o000);
  assert.throws(() => migration.importStraggler(projects[0], 'todos.md', null), /EACCES/);
});

test('a straggler ticks what the plan has already: a todo, a phase and an item that Axiboard added meanwhile', (t) => {
  const { migration, projects, root, store } = migrationSetup(t, {
    'plan-tracker.md': '## P1\n- [ ] a\n\n## P2\n- [ ] b\n',
    'todos.md': '- [ ] t1\n',
  });
  migration.migrateProject(projects[0]);
  const shot = store.snapshot('p');
  // In Axiboard meanwhile: a todo, a phase and an item the old file does not have.
  store.applyOps('p', [
    { op: 'add_todo', text: 'added todo', done: false },
    { op: 'add_phase', text: 'P3', done: false, ref: 'r' },
    { op: 'add_item', phase: shot.plan.phases[0].id, text: 'added item', done: false },
  ]);
  fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] t1\n- [x] added todo\n');
  fs.writeFileSync(path.join(root, 'plan-tracker.md'), '## P1\n- [ ] a\n- [x] added item\n\n## [x] P2\n- [ ] b\n\n## [x] P3\n');
  migration.importStraggler(projects[0], 'todos.md', 's');
  migration.importStraggler(projects[0], 'plan-tracker.md', 's');
  const now = store.snapshot('p');
  assert.deepEqual(
    now.todos.map((todo) => [todo.text, todo.done]),
    [
      ['t1', false],
      ['added todo', true],
    ],
  );
  assert.deepEqual(
    now.plan.phases.map((phase) => [phase.title, phase.headingDone ?? null, phase.items.map((item) => [item.text, item.done])]),
    [
      [
        'P1',
        null,
        [
          ['a', false],
          ['added item', true],
        ],
      ],
      ['P2', true, [['b', false]]],
      ['P3', true, []],
    ],
  );
});

test('which store a project is in: its files until it moves, the database after, and files for a project that is not known', (t) => {
  const { migration, projects } = migrationSetup(t);
  assert.equal(migration.storeOf('p'), 'files');
  assert.equal(migration.storeOf('nobody'), 'files');
  migration.migrateProject(projects[0]);
  assert.equal(migration.storeOf('p'), 'db');
  assert.equal(migration.stamp(), '2026-12-12T10-00-00-000Z');
  assert.equal(migration.errorOf('p'), null);
});

test('the names of the files the move works with', () => {
  assert.equal(BACKUP_DIR, '.axiboard-backup');
  assert.equal(NOTE_FILE, 'note.md');
  assert.deepEqual([...PLAN_FILES], ['plan.md', 'plan-tracker.md', 'todos.md']);
});

test('an export into a folder that cannot be made is an error, not a throw', (t) => {
  const { migration, projects, root } = migrationSetup(t);
  fs.writeFileSync(path.join(root, 'in-the-way'), 'a file');
  const result = migration.exportFilesTo(projects[0], path.join(root, 'in-the-way', 'export'));
  assert.equal(typeof result.error, 'string');
  assert.equal(migration.exportFiles({ ...projects[0], root: path.join(root, 'not-there') }).error, `The project folder is not there: ${path.join(root, 'not-there')}`);
});

const { readPlanSteps } = require(srcPaths.file('src/main/plan-migration'));

test('a plan written as text: its headings with items are phases, its loose items take the name of its title, code is skipped', () => {
  const text = [
    '# The big plan',
    '',
    '- first loose item',
    '1. numbered loose',
    '',
    '## [x] Phase A',
    '- [ ] one',
    '  - [x] nested',
    '* two',
    '',
    '```',
    '## Not a heading',
    '- not an item',
    '```',
    '',
    '## Empty phase',
    '',
    '### Phase B ###',
    '1) step',
    '- [X] done step',
    '',
    '#',
    '- under a line that is no heading',
    '~~~~',
    '- hidden',
    '~~~',
    '- still hidden',
    '~~~~',
    '- visible',
  ].join('\n');
  assert.deepEqual(readPlanSteps(text, 'fallback'), [
    {
      text: 'The big plan',
      done: null,
      items: [
        { text: 'first loose item', done: false },
        { text: 'numbered loose', done: false },
      ],
    },
    {
      text: 'Phase A',
      done: true,
      items: [
        { text: 'one', done: false },
        { text: 'nested', done: true },
        { text: 'two', done: false },
      ],
    },
    {
      text: 'Phase B',
      done: null,
      items: [
        { text: 'step', done: false },
        { text: 'done step', done: true },
        { text: 'under a line that is no heading', done: false },
        { text: 'visible', done: false },
      ],
    },
  ]);
  assert.deepEqual(readPlanSteps('- only items\n', 'My notes'), [{ text: 'My notes', done: null, items: [{ text: 'only items', done: false }] }]);
  assert.deepEqual(readPlanSteps('- only items\n', ''), [{ text: 'Plan', done: null, items: [{ text: 'only items', done: false }] }]);
  assert.deepEqual(readPlanSteps('## Phase\n\nJust words.\n', 'x'), []);
  assert.deepEqual(readPlanSteps('', 'x'), []);
});
