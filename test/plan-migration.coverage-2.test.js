// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of src/main/plan-migration.ts: the files that cannot be looked at, read or flushed, a backup that does not match, the note
// that cannot be written, the failures that say nothing, projects that wait or fail, and the stragglers of a plan that never had
// that file.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const { createPlanStore } = require(srcPaths.file('src/main/plan-store'));
const { createPlanMigration, readTracker, readPlanSteps } = require(srcPaths.file('src/main/plan-migration'));
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

function tempRoot(t) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'ax-plan-migration-cov2-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  return root;
}

function migrationSetup(t, files = {}, log = {}) {
  const projects = [];
  const db = makeMemoryPlanDb({ projects: () => projects, links: () => [] });
  db.getProject = (id) => projects.find((p) => p.id === id) || null;
  db.listProjects = () => projects.map((p) => ({ ...p }));
  let tick = Date.parse('2026-12-12T10:00:00.000Z');
  let ids = 0;
  const store = createPlanStore({ db, now: () => new Date(tick++).toISOString(), newId: () => `e${++ids}` });
  const root = tempRoot(t);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  projects.push({ id: 'p', name: 'Demo', root, planStore: 'files' });
  const errors = [];
  const migration = createPlanMigration({
    db,
    store,
    now: () => '2026-12-12T10:00:00.000Z',
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')), ...log },
  });
  return { db, store, projects, root, migration, errors };
}

/** Make `name` of fs fail for the paths that `when` says, with what `fail` gives; the others go on as before. */
function breakFs(t, name, when, fail) {
  const real = fs[name];
  return t.mock.method(fs, name, (file, ...rest) => {
    if (when(String(file))) throw fail();
    return real(file, ...rest);
  });
}
const withCode = (code) => () => Object.assign(new Error(`${code}: it failed`), { code });

test('a plan file that is gone, or cannot be looked at or read, is told apart: a file that is not there is nothing, any other failure is an error', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] one\n- [ ] two\n');
  const isTodos = (file) => file.endsWith('todos.md');
  const gone = breakFs(t, 'readFileSync', isTodos, withCode('ENOENT'));
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', null), { imported: false });
  gone.mock.restore();
  const broken = breakFs(t, 'readFileSync', isTodos, () => new Error('the disk is broken'));
  assert.throws(() => migration.importStraggler(projects[0], 'todos.md', null), /the disk is broken/);
  broken.mock.restore();
  breakFs(t, 'statSync', isTodos, () => new Error('no way to look'));
  assert.throws(() => migration.importStraggler(projects[0], 'todos.md', null), /no way to look/);
});

test('a note is written all the same when its folder cannot be opened, flushed or closed', (t) => {
  const { migration, projects, root } = migrationSetup(t);
  const { openSync, fsyncSync, closeSync } = fs;
  let folderFd = null;
  const open = t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    if (flags === 'r' && String(file) === root) throw new Error('EACCES');
    return openSync(file, flags, ...rest);
  });
  migration.addToNote(projects[0], [{ heading: 'First', text: 'One' }]);
  open.mock.restore();
  t.mock.method(fs, 'openSync', (file, flags, ...rest) => {
    const fd = openSync(file, flags, ...rest);
    if (flags === 'r' && String(file) === root) folderFd = fd;
    return fd;
  });
  t.mock.method(fs, 'fsyncSync', (fd) => {
    if (fd === folderFd) throw new Error('EINVAL');
    return fsyncSync(fd);
  });
  t.mock.method(fs, 'closeSync', (fd) => {
    closeSync(fd);
    if (fd === folderFd) {
      folderFd = null; // the number is free for the next file
      throw new Error('EBADF');
    }
  });
  migration.addToNote(projects[0], [{ heading: 'Second', text: 'Two' }]);
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), '## First\n\nOne\n\n## Second\n\nTwo\n');
});

test('a tracker heading with no text is a line left out, and a plan heading with no text starts no phase', () => {
  const tracker = readTracker('## \n## Real\n- [ ] item\n');
  assert.deepEqual(tracker.phases, [{ text: 'Real', done: null, items: [{ text: 'item', done: false }] }]);
  assert.deepEqual(tracker.notes, ['## ']);
  assert.deepEqual(readPlanSteps('## \n- loose\n## Real\n- a\n', 'Fallback'), [
    { text: 'Fallback', done: null, items: [{ text: 'loose', done: false }] },
    { text: 'Real', done: null, items: [{ text: 'a', done: false }] },
  ]);
});

test('a backup that does not read back as the file stops the move, whether it is other bytes or gone, and the files stay', (t) => {
  for (const [label, fail] of [
    ['other bytes', null],
    ['gone', withCode('ENOENT')],
  ]) {
    const { migration, projects, root } = migrationSetup(t, { 'plan.md': '# Plan\n\nBuild.\n' });
    const real = fs.readFileSync;
    const inBackup = (file) => file.includes('.axiboard-backup') && file.endsWith('plan.md');
    const mock = fail ? breakFs(t, 'readFileSync', inBackup, fail) : t.mock.method(fs, 'readFileSync', (file, ...rest) => (inBackup(String(file)) ? Buffer.from('tampered') : real(file, ...rest)));
    const result = migration.migrateProject(projects[0]);
    mock.mock.restore();
    assert.equal(result.ok, false, label);
    assert.match(result.error, /The backup of plan\.md does not match the file/, label);
    assert.equal(migration.errorOf('p'), result.error);
    assert.equal(fs.existsSync(path.join(root, 'plan.md')), true, label);
    assert.equal(projects[0].planStore, 'files', label);
  }
});

test('a section with no text, or one the note has already, adds nothing; a note that cannot be replaced is an error that leaves its temporary file', (t) => {
  const { migration, projects, root } = migrationSetup(t);
  migration.addToNote(projects[0], [{ heading: 'Empty', text: ' \n ' }]);
  assert.equal(fs.existsSync(path.join(root, 'note.md')), false);
  migration.addToNote(projects[0], [
    { heading: 'Once', text: 'Same text' },
    { heading: 'Again', text: 'Same text' },
  ]);
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), '## Once\n\nSame text\n');
  fs.rmSync(path.join(root, 'note.md'));
  fs.mkdirSync(path.join(root, 'note.md'));
  breakFs(
    t,
    'unlinkSync',
    () => true,
    () => new Error('EBUSY'),
  );
  assert.throws(() => migration.addToNote(projects[0], [{ heading: 'Lost', text: 'Never written' }]));
  assert.equal(fs.readdirSync(root).filter((name) => name.startsWith('.note.md.axiboard-')).length, 1, 'the clean-up that failed leaves it for the next');
});

test('the text of a plan is moved only for a project that is in the database, is known and has its folder', (t) => {
  const { migration, projects, db, root } = migrationSetup(t);
  assert.equal(migration.retireText({ id: 'nobody', name: 'Nobody', root }), false, 'not a project');
  assert.equal(migration.retireText(projects[0]), false, 'still in files');
  migration.migrateProject(projects[0]);
  db.savePlanDoc({ projectId: 'p', body: 'Kept text.\n', revision: 1, updatedAt: 't', updatedBy: null });
  projects[0].root = path.join(root, 'gone');
  assert.equal(migration.retireText(projects[0]), false, 'its folder is not there');
});

test('a failure that is not an Error, or says nothing, is told as its text, whichever step it was in', (t) => {
  for (const [thrown, told] of [
    [null, 'null'],
    ['plain failure', 'plain failure'],
  ]) {
    const fail = () => {
      throw thrown;
    };
    const text = migrationSetup(t);
    text.migration.migrateProject(text.projects[0]);
    text.db.savePlanDoc({ projectId: 'p', body: 'Kept text.\n', revision: 1, updatedAt: 't', updatedBy: null });
    const mkdir = breakFs(t, 'mkdirSync', (file) => file.includes('.axiboard-backup'), fail);
    assert.equal(text.migration.retireText(text.projects[0]), false);
    mkdir.mock.restore();
    assert.ok(text.errors.join('\n').includes(`could not move the plan's text of Demo into its note ${told}`));

    const pending = migrationSetup(t);
    pending.migration.migrateProject(pending.projects[0]);
    pending.db.insertPlanImport({ projectId: 'p', file: 'plan.md', kind: 'pending', importedAt: '2026-12-11T09:30:00.000Z', sha256: 'x', content: 'Waiting.\n', backupPath: null, revision: null });
    pending.db.updatePlanImport = fail;
    pending.migration.migrateAll();
    assert.ok(pending.errors.join('\n').includes(`could not move a plan.md of Demo into its note ${told}`));

    const moving = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
    const mkdirMove = breakFs(t, 'mkdirSync', (file) => file.includes('.axiboard-backup'), fail);
    const result = moving.migration.migrateProject(moving.projects[0]);
    mkdirMove.mock.restore();
    assert.deepEqual([result.ok, result.error], [false, told]);
  }
});

test('a project whose store is not set is in files, and the lines of its todos that are not todos go into the note', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] one\nA line that is no todo\n' });
  delete projects[0].planStore;
  assert.equal(migration.migrateProject(projects[0]).migrated, true);
  assert.match(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), /Lines of todos\.md that were not a todo \(2026-12-12\)\n\nA line that is no todo/);
  assert.equal(migration.backupDir('p'), path.join(root, '.axiboard-backup', 'plan-files-2026-12-12'));
  assert.equal(migrationSetup(t).migration.backupDir('p'), null, 'no move, no backup');
});

test('a file that changed or went while the move ended stays, to be read as a straggler', (t) => {
  const { migration, projects, db, root } = migrationSetup(t, { 'todos.md': '- [ ] a\n', 'plan.md': 'Plan text\n' });
  const transaction = db.planTransaction;
  let depth = 0;
  db.planTransaction = (fn) => {
    depth++;
    const out = transaction(fn);
    if (--depth === 0) {
      fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] a\n- [ ] b\n');
      fs.rmSync(path.join(root, 'plan.md'));
    }
    return out;
  };
  assert.equal(migration.migrateProject(projects[0]).migrated, true);
  assert.equal(fs.readFileSync(path.join(root, 'todos.md'), 'utf8'), '- [ ] a\n- [ ] b\n');
  assert.equal(fs.existsSync(path.join(root, 'plan.md')), false);
});

test('a plan the store refuses stops the move, and a straggler the store refuses is an error that migrateAll tells', (t) => {
  const { migration, projects, store, root, errors } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  const importOps = store.importOps;
  store.importOps = () => ({ ok: false, error: 'too much to take' });
  assert.deepEqual(migration.migrateProject(projects[0]), { ok: false, error: 'too much to take' });
  store.importOps = importOps;
  assert.equal(migration.migrateProject(projects[0]).ok, true);
  fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] one\n- [ ] two\n');
  store.importOps = () => ({ ok: false, error: 'too much to take' });
  assert.throws(() => migration.importStraggler(projects[0], 'todos.md', null), /too much to take/);
  assert.deepEqual(migration.migrateAll(), { migrated: [], failed: [], waiting: [] });
  assert.match(errors.join('\n'), /could not read todos\.md of Demo/);
});

test('every project is sorted: moved, waiting for its folder, failed, or already in the database; and a list that cannot be read is said', (t) => {
  const { migration, projects, db, errors } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  const blocked = tempRoot(t);
  fs.writeFileSync(path.join(blocked, 'plan.md'), 'Plan\n');
  fs.writeFileSync(path.join(blocked, '.axiboard-backup'), 'a file where the folder goes');
  projects.push({ id: 'waits', name: 'Waits', root: path.join(blocked, 'not-there'), planStore: 'files' });
  projects.push({ id: 'fails', name: 'Fails', root: blocked, planStore: 'files' });
  projects.push({ id: 'done', name: 'Done', root: tempRoot(t), planStore: 'db' });
  assert.deepEqual(migration.migrateAll(), { migrated: ['p'], failed: ['fails'], waiting: ['waits'] });
  db.listProjects = () => {
    throw new Error('the database is closed');
  };
  assert.deepEqual(migration.migrateAll(), { migrated: [], failed: [], waiting: [] });
  assert.match(errors.join('\n'), /could not list the projects/);
});

test('a straggler for a project that is not in the database, or one already read that cannot be deleted, is left as it is', (t) => {
  const { migration, projects, root, errors } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  assert.deepEqual(migration.importStraggler({ id: 'nobody', name: 'Nobody', root }, 'todos.md', null), { imported: false });
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', null), { imported: false }, 'still in files');
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] one\n');
  breakFs(
    t,
    'unlinkSync',
    (file) => file.endsWith('todos.md'),
    () => new Error('EBUSY'),
  );
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', null), { imported: false });
  assert.match(errors.join('\n'), /could not delete .*todos\.md EBUSY/);
});

test('a tracker that appears after a move that had none is read whole, and a todo written twice is read once', (t) => {
  const { migration, projects, store, root } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'plan-tracker.md'), '## Phase\n- [ ] step\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'plan-tracker.md', 's'), { imported: true });
  fs.writeFileSync(path.join(root, 'todos.md'), '- [ ] one\n- [ ] one\n- [ ] two\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', 's'), { imported: true });
  const shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((phase) => [phase.title, phase.items.map((item) => item.text)]),
    [['Phase', ['step']]],
  );
  assert.deepEqual(
    shot.todos.map((todo) => todo.text),
    ['one', 'two'],
  );
});
