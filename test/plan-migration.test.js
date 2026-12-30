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
  db.getProject = (id) => projects.find((p) => p.id === id) || null;
  db.listProjects = () => projects.map((p) => ({ ...p }));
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
    {
      text: 'Phase 1: A',
      done: null,
      items: [
        { text: 'Done', done: true },
        { text: 'nested', done: false },
      ],
    },
    { text: 'Phase 2: B', done: true, items: [] },
  ]);
  assert.deepEqual(tracker.notes, ['- [ ] before any phase', 'Some words', '### Details']);
  const flat = readTracker('- [x] First\n  - [ ] under it\n- [ ] Second\r\n');
  assert.deepEqual(flat.phases, [
    { text: 'First', done: true, items: [{ text: 'under it', done: false }] },
    { text: 'Second', done: false, items: [] },
  ]);
  assert.deepEqual(readTodos('# Demo todos\n\n- [ ] One\n## Later\n* [X] Two\n').todos, [
    { text: 'One', done: false },
    { text: 'Two', done: true },
  ]);
  assert.deepEqual(readTodos('# Demo todos\n\n- [ ] One\n## Later\n').notes, ['## Later']);
});

function migrationSetup(t, files = {}) {
  const env = setup();
  const root = tmpDir(t);
  for (const [name, text] of Object.entries(files)) fs.writeFileSync(path.join(root, name), text);
  env.projects.push({ id: 'p', name: 'Demo', root, planStore: 'files' });
  const stragglers = [];
  env.migration = createPlanMigration({
    db: env.db,
    store: env.store,
    now: () => '2026-12-12T10:00:00.000Z',
    log: { info() {}, error() {} },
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
  assert.match(fs.readFileSync(path.join(backup, 'README.md'), 'utf8'), /go back to Axiboard 1\.5 or earlier/);
  for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(root, name)), false, name);
  assert.equal(projects[0].planStore, 'db');
  const shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.items.map((i) => [i.text, i.done])]),
    [
      [
        'Phase 1: Build',
        [
          ['Tables', true],
          ['Store', false],
        ],
      ],
      ['Phase 2: Ship', []],
    ],
  );
  assert.deepEqual(
    shot.todos.map((t) => [t.text, t.done]),
    [
      ['Icon', false],
      ['Name', true],
    ],
  );
  // The plan has no text: plan.md, and the lines that are not a phase or an item, go into the note.
  assert.deepEqual(store.readText('p'), { body: '', revision: 0 });
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), '## plan.md, moved here from the project folder (2026-12-12)\n\n# Demo plan\n\nBuild it.\n\n' + '## Lines of plan-tracker.md that were not a phase or an item (2026-12-12)\n\nA note\n');
  const imports = db.listPlanImports('p');
  assert.deepEqual(
    imports.map((i) => [i.file, i.kind, i.sha256, i.content, i.revision]),
    [
      ['plan.md', 'migration', sha(plan), plan, null],
      ['plan-tracker.md', 'migration', sha(tracker), tracker, null],
      ['todos.md', 'migration', sha(todos), todos, null],
    ],
  );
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
  assert.deepEqual(
    store.snapshot('p').todos.map((t) => t.text),
    ['One'],
  );
});

test('a crash between the import and the delete: the next look deletes the file it already read', (t) => {
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] One\n' });
  const unlink = fs.unlinkSync;
  fs.unlinkSync = () => {
    throw new Error('crash');
  };
  try {
    migration.migrateProject(projects[0]);
  } finally {
    fs.unlinkSync = unlink;
  }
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
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.items.map((i) => [i.text, i.done])]),
    [
      [
        'Phase 1: Build',
        [
          ['Tables', true],
          ['Store', false],
        ],
      ],
      ['Phase 2: Ship', [['Release', false]]],
    ],
  );
  assert.deepEqual(
    shot.todos.map((t) => [t.text, t.done]),
    [
      ['Icon', true],
      ['Name', false],
      ['Docs', false],
    ],
  );
  assert.deepEqual(
    links.map((l) => [l.itemText, l.sessionId]),
    [
      ['Tables', 'old-session'],
      ['Icon', 'old-session'],
    ],
  );
  assert.equal(fs.existsSync(path.join(root, 'todos.md')), false);
  assert.deepEqual(fs.readdirSync(path.join(root, '.axiboard-backup', 'stragglers')).sort(), ['2026-12-12T10-00-00-000Z-plan-tracker.md', '2026-12-12T10-00-00-000Z-todos.md']);
  assert.deepEqual(stragglers, [
    ['p', { file: 'plan-tracker.md', sessionId: 'old-session' }],
    ['p', { file: 'todos.md', sessionId: 'old-session' }],
  ]);
});

test('a straggling plan.md goes into the note, once, and the file is put away', (t) => {
  const { migration, projects, root, store, db } = migrationSetup(t, { 'plan.md': '# Plan\n\nv1\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n\nv2 from an old session\n');
  assert.deepEqual(migration.importStraggler(projects[0], 'plan.md', null), { imported: true });
  assert.equal(fs.existsSync(path.join(root, 'plan.md')), false);
  assert.deepEqual(store.readText('p'), { body: '', revision: 0 });
  const note = fs.readFileSync(path.join(root, 'note.md'), 'utf8');
  assert.match(note, /## plan\.md written by a session after the plan moved into Axiboard \(2026-12-12 10:00 UTC\)\n\n# Plan\n\nv2 from an old session\n$/);
  assert.deepEqual(
    db
      .listPlanImports('p')
      .map((i) => [i.file, i.kind])
      .slice(-1),
    [['plan.md', 'straggler']],
  );
  // The same text written again: put away, and not added twice.
  fs.writeFileSync(path.join(root, 'plan.md'), '# Plan\n\nv2 from an old session\n');
  migration.importStraggler(projects[0], 'plan.md', null);
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), note);
});

test('exportFiles writes the tracker and the todos of 1.5 and earlier into the backup folder', (t) => {
  const { migration, projects, root, store } = migrationSetup(t);
  migration.migrateProject(projects[0]);
  store.applyOps('p', [
    { op: 'add_phase', text: 'Phase 1', ref: 'a' },
    { op: 'add_item', phase: 'a', text: 'One', done: true },
    { op: 'add_todo', text: 'Later' },
  ]);
  const result = migration.exportFiles(projects[0]);
  assert.equal(result.ok, true);
  assert.equal(path.dirname(result.dir), path.join(root, '.axiboard-backup'));
  assert.deepEqual(fs.readdirSync(result.dir).sort(), ['plan-tracker.md', 'todos.md']);
  assert.equal(fs.readFileSync(path.join(result.dir, 'plan-tracker.md'), 'utf8'), '# Demo plan tracker\n\n## Phase 1\n- [x] One\n');
  assert.equal(fs.readFileSync(path.join(result.dir, 'todos.md'), 'utf8'), '# Demo todos\n\n- [ ] Later\n');
});

// --- Review findings ---

test('a big tracker moves in one go: a phase with 250 items, and 150 phases of 2 items', (t) => {
  const items = Array.from({ length: 250 }, (_, i) => `- [ ] item ${i}`).join('\n');
  for (const tracker of [`## Phase 1\n${items}\n`, Array.from({ length: 150 }, (_, i) => `## Phase ${i}\n- [ ] a${i}\n- [x] b${i}\n`).join('\n')]) {
    const { migration, projects, store, root } = migrationSetup(t, { 'plan-tracker.md': tracker });
    const result = migration.migrateProject(projects[0]);
    assert.equal(result.ok, true, result.error);
    assert.equal(projects[0].planStore, 'db');
    const phases = store.snapshot('p').plan.phases;
    assert.equal(
      phases.reduce((n, phase) => n + phase.items.length, 0),
      phases.length === 1 ? 250 : 300,
    );
    if (phases.length > 1) assert.equal(phases.length, 150);
    assert.equal(fs.existsSync(path.join(root, 'plan-tracker.md')), false);
  }
});

test('a straggler with more than 200 changes is read whole', (t) => {
  const { migration, projects, root, store } = migrationSetup(t, { 'todos.md': '- [ ] first\n' });
  migration.migrateProject(projects[0]);
  const added = Array.from({ length: 300 }, (_, i) => `- [ ] new ${i}`).join('\n');
  fs.writeFileSync(path.join(root, 'todos.md'), `- [ ] first\n${added}\n`);
  assert.deepEqual(migration.importStraggler(projects[0], 'todos.md', null), { imported: true });
  assert.equal(store.snapshot('p').todos.length, 301);
});

test('old files keep their length: a 2500-character item moves, and a plan.md over 2,000,000 characters goes whole into the note', (t) => {
  const long = 'x'.repeat(2500);
  const big = `# Big\n\n${'y'.repeat(2_000_001)}\n`;
  const { migration, projects, store, root } = migrationSetup(t, { 'plan-tracker.md': `## P\n- [ ] ${long}\n`, 'plan.md': big });
  assert.equal(migration.migrateProject(projects[0]).ok, true);
  assert.equal(store.snapshot('p').plan.phases[0].items[0].text, long);
  assert.ok(fs.readFileSync(path.join(root, 'note.md'), 'utf8').includes(big.trim()));
  // What people and agents send keeps its limits.
  assert.match(store.applyOps('p', [{ op: 'add_todo', text: long }]).error, /at most 2000/);
});

test('a straggler written again between its read and its move is read again', (t) => {
  const { migration, projects, root, store, db } = migrationSetup(t, { 'todos.md': '- [ ] one\n' });
  migration.migrateProject(projects[0]);
  const file = path.join(root, 'todos.md');
  fs.writeFileSync(file, '- [ ] one\n- [ ] two\n');
  // The session writes the file again while the first version is being read.
  const insert = db.insertPlanImport;
  let once = false;
  db.insertPlanImport = (row) => {
    if (!once) {
      once = true;
      fs.writeFileSync(file, '- [ ] one\n- [ ] two\n- [ ] three\n');
    }
    return insert(row);
  };
  migration.importStraggler(projects[0], 'todos.md', null);
  db.insertPlanImport = insert;
  assert.deepEqual(
    store.snapshot('p').todos.map((todo) => todo.text),
    ['one', 'two', 'three'],
  );
  assert.equal(fs.existsSync(file), false);
});

test('a plan file that cannot be read fails the move, deletes nothing and is said', (t) => {
  if (process.getuid && process.getuid() === 0) return t.skip('root reads any file');
  if (process.platform === 'win32') return t.skip('no file modes');
  const { migration, projects, root } = migrationSetup(t, { 'todos.md': '- [ ] one\n', 'plan.md': '# Plan\n' });
  const locked = path.join(root, 'plan.md');
  fs.chmodSync(locked, 0o000);
  let result;
  try {
    result = migration.migrateProject(projects[0]);
  } finally {
    fs.chmodSync(locked, 0o600);
  }
  assert.equal(result.ok, false);
  assert.match(result.error, /EACCES/);
  assert.match(migration.errorOf('p'), /EACCES/);
  assert.equal(projects[0].planStore, 'files');
  assert.equal(fs.existsSync(path.join(root, 'todos.md')), true);
});

test('a straggler changes only what changed in its file since Axiboard last read it: deleted or unticked entries stay so', (t) => {
  const { migration, projects, root, store } = migrationSetup(t, {
    'plan-tracker.md': '## P1\n- [x] a\n- [ ] b\n- [ ] c\n- [x] e\n\n## P2\n- [ ] f\n',
    'todos.md': '- [x] t1\n- [ ] t2\n',
  });
  migration.migrateProject(projects[0]);
  let shot = store.snapshot('p');
  const [p1, p2] = shot.plan.phases;
  const item = (text) => p1.items.find((i) => i.text === text).id;
  // In Axiboard meanwhile: "a" unticked, "b" deleted, P2 renamed, t1 unticked, t2 deleted.
  store.applyOps('p', [
    { op: 'set_done', id: item('a'), done: false },
    { op: 'delete', id: item('b') },
    { op: 'set_text', id: p2.id, text: 'P2 renamed' },
    { op: 'set_done', id: shot.todos[0].id, done: false },
    { op: 'delete', id: shot.todos[1].id },
  ]);
  // A session with the old rules writes its stale copy, with its own changes: "c" ticked, "e" unticked, "d" and t3 added.
  fs.writeFileSync(path.join(root, 'plan-tracker.md'), '## P1\n- [x] a\n- [ ] b\n- [x] c\n- [ ] e\n- [ ] d\n\n## P2\n- [x] f\n');
  fs.writeFileSync(path.join(root, 'todos.md'), '- [x] t1\n- [ ] t2\n- [ ] t3\n');
  migration.importStraggler(projects[0], 'plan-tracker.md', 's');
  migration.importStraggler(projects[0], 'todos.md', 's');
  shot = store.snapshot('p');
  assert.deepEqual(
    shot.plan.phases.map((p) => [p.title, p.items.map((i) => [i.text, i.done])]),
    [
      [
        'P1',
        [
          ['a', false],
          ['c', true],
          ['e', false],
          ['d', false],
        ],
      ],
      ['P2 renamed', [['f', false]]],
    ],
  );
  assert.deepEqual(
    shot.todos.map((todo) => [todo.text, todo.done]),
    [
      ['t1', false],
      ['t3', false],
    ],
  );
  // The straggler is now what the next one is compared with.
  fs.writeFileSync(path.join(root, 'todos.md'), '- [x] t1\n- [ ] t2\n- [x] t3\n');
  migration.importStraggler(projects[0], 'todos.md', 's');
  assert.deepEqual(
    store.snapshot('p').todos.map((todo) => [todo.text, todo.done]),
    [
      ['t1', false],
      ['t3', true],
    ],
  );
});

test('a plan.md with CRLF line ends goes into the note with \\n; the backup keeps the bytes', (t) => {
  const crlf = '# Plan\r\n\r\nStep one.\r\nStep two.\r\n';
  const { migration, projects, root } = migrationSetup(t, { 'plan.md': crlf });
  migration.migrateProject(projects[0]);
  assert.match(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), /\n\n# Plan\n\nStep one\.\nStep two\.\n$/);
  assert.equal(fs.readFileSync(path.join(root, '.axiboard-backup', 'plan-files-2026-12-12', 'plan.md'), 'utf8'), crlf);
});

test('the text 1.6 kept moves into the note once, after a checked copy in the backup folder; a pending plan.md goes there too', (t) => {
  const { migration, projects, root, store, db } = migrationSetup(t, { 'plan-tracker.md': '## P\n- [ ] one\n' });
  migration.migrateProject(projects[0]);
  fs.writeFileSync(path.join(root, 'note.md'), 'My own note.\n');
  db.savePlanDoc({ projectId: 'p', body: '# Plan of 1.6\n\nWhy and how.\n', revision: 4, updatedAt: 't', updatedBy: null });
  db.insertPlanImport({ projectId: 'p', file: 'plan.md', kind: 'pending', importedAt: '2026-12-11T09:30:00.000Z', sha256: 'x', content: 'A plan.md left waiting.\r\n', backupPath: null, revision: null });
  const moved = migration.migrateAll();
  assert.deepEqual(moved.migrated, []);
  assert.equal(fs.readFileSync(path.join(root, '.axiboard-backup', 'plan-text-2026-12-12.md'), 'utf8'), '# Plan of 1.6\n\nWhy and how.\n');
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), "My own note.\n\n## The plan's text, moved here from Axiboard's Plan tab (2026-12-12)\n\n# Plan of 1.6\n\nWhy and how.\n\n" + '## plan.md written by a session after the plan moved into Axiboard (2026-12-11 09:30 UTC)\n\nA plan.md left waiting.\n');
  assert.deepEqual(store.readText('p'), { body: '', revision: 5 });
  assert.deepEqual(
    db
      .listPlanImports('p')
      .filter((i) => i.kind === 'text' || i.kind === 'noted')
      .map((i) => [i.kind, i.content, i.revision]),
    [
      ['noted', 'A plan.md left waiting.\r\n', null],
      ['text', '# Plan of 1.6\n\nWhy and how.\n', 4],
    ],
  );
  // The next start: nothing more.
  const note = fs.readFileSync(path.join(root, 'note.md'), 'utf8');
  migration.migrateAll();
  assert.equal(fs.readFileSync(path.join(root, 'note.md'), 'utf8'), note);
  assert.deepEqual(store.readText('p'), { body: '', revision: 5 });
});

test('a text 1.6 kept stays when its note cannot be written, and moves on the next start', (t) => {
  const { migration, projects, root, store, db } = migrationSetup(t);
  migration.migrateProject(projects[0]);
  db.savePlanDoc({ projectId: 'p', body: 'Kept text.\n', revision: 1, updatedAt: 't', updatedBy: null });
  // A folder where the note should be: it cannot be written.
  const notePath = path.join(root, 'note.md');
  fs.mkdirSync(notePath);
  assert.equal(migration.retireText(projects[0]), false);
  assert.deepEqual(store.readText('p'), { body: 'Kept text.\n', revision: 1 });
  assert.equal(
    db.listPlanImports('p').some((i) => i.kind === 'text'),
    false,
  );
  fs.rmdirSync(notePath);
  assert.equal(migration.retireText(projects[0]), true);
  assert.equal(fs.readFileSync(notePath, 'utf8'), "## The plan's text, moved here from Axiboard's Plan tab (2026-12-12)\n\nKept text.\n");
  // The copy of the first try is the same text: used again, not doubled.
  assert.deepEqual(
    fs.readdirSync(path.join(root, '.axiboard-backup')).filter((name) => name.startsWith('plan-text-')),
    ['plan-text-2026-12-12.md'],
  );
  assert.deepEqual(store.readText('p'), { body: '', revision: 2 });
});
