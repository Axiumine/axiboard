// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// projects.ts: what a phone, the old plan files and the plan watcher see of a project.
const srcPaths = require('../testing/paths');
const { standInWatch } = require('../testing/stand-in-watch');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { isDeepStrictEqual } = require('util');
const { waitUntil } = require('../testing/wait-until');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

// --- A phone and the plan in the database ---
//
// What a phone calls goes through remote-api.js's checks, then to the
// handlers main.js gives it: the same projects.js functions, the line-based
// changes through changePlanLine, and the phone's files with the plan's three
// files answered from the database (remote-plan.js withPlanFiles).
const { createRemoteApi } = require(srcPaths.file('remote-api'));
const { createPhoneFiles } = require(srcPaths.file('remote-files'));
const { withPlanFiles } = require(srcPaths.file('remote-plan'));

function phoneApi(roots) {
  const phoneFiles = createPhoneFiles({ roots, shell: { showItemInFolder() {}, openPath: async () => '', trashItem: async () => {} } });
  const handlers = {
    'get-project-plan': (_e, id) => projects.readProjectPlan(id),
    'append-plan-item': (_e, id, kind, text) => projects.appendPlanItem(id, kind, text),
    'create-project-file': (_e, id, name, content) => projects.createProjectFile(id, name, content),
    'get-plan-text': (_e, id) => projects.getPlanText(id),
    'save-plan-text': (_e, id, body, revision) => projects.savePlanText(id, body, revision),
    'apply-plan-ops': (_e, id, ops) => projects.applyPlanOps(id, ops),
    'resolve-plan-straggler': (_e, id, action) => projects.resolvePlanStraggler(id, action),
  };
  const lineChange = (channel) => (_client, id, kind, line, value, expected) => projects.changePlanLine(id, { kind, lineNo: line, expected }, channel === 'set-plan-item' ? { done: !!value } : { text: value });
  const files = withPlanFiles(
    {
      'read-project-file': (_client, projectPath, relativePath) => phoneFiles.read(projectPath, relativePath),
      'read-project-file-chunk': (_client, projectPath, relativePath, offset) => phoneFiles.chunk(projectPath, relativePath, offset),
      'save-project-file': (_client, projectPath, relativePath, content, expectedVersion) => phoneFiles.save(projectPath, relativePath, content, expectedVersion),
      'locate-file': (_client, filePath, cwd) => phoneFiles.locate(filePath, cwd),
    },
    { projects, roots },
  );
  const api = createRemoteApi({
    getHandler: (channel) => (handlers[channel] ? { fn: handlers[channel] } : null),
    localMethods: { 'set-plan-item': lineChange('set-plan-item'), 'edit-plan-item': lineChange('edit-plan-item'), ...files },
  });
  return async (method, params) => {
    const answer = await api.call(method, params);
    if ('error' in answer) throw new Error(answer.error);
    return answer.result;
  };
}

test('a phone of 1.4 reads, ticks, edits and adds to the plan in the database as it did with the files', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Phoned' });
    const call = phoneApi(() => [project.root]);
    assert.deepEqual(await call('append-plan-item', [project.id, 'plan', 'Phase 1: Start']), { ok: true });
    const phase = projects.readProjectPlan(project.id).plan.phases[0].id;
    assert.equal(
      projects.applyPlanOps(project.id, [
        { op: 'add_item', phase, text: 'one' },
        { op: 'add_item', phase, text: 'two' },
      ]).ok,
      true,
    );
    assert.deepEqual(await call('append-plan-item', [project.id, 'todos', 'Call back']), { ok: true });

    let plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(
      plan.plan.phases.map((p) => [p.title, p.line, p.items.map((i) => [i.text, i.line, i.done])]),
      [
        [
          'Phase 1: Start',
          0,
          [
            ['one', 1, false],
            ['two', 2, false],
          ],
        ],
      ],
    );
    assert.deepEqual(
      plan.todos.map((x) => [x.text, x.line]),
      [['Call back', 0]],
    );
    assert.equal(plan.trackerPath, path.join(project.root, 'plan-tracker.md'));

    // A tick and an edit with the text the phone saw on the line.
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 2, true, 'two']), { ok: true, text: 'two' });
    assert.deepEqual(await call('edit-plan-item', [project.id, 'todos', 0, 'Call the client back', 'Call back']), { ok: true, text: 'Call the client back', previous: 'Call back' });
    plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(
      plan.plan.phases[0].items.map((i) => [i.text, i.done]),
      [
        ['one', false],
        ['two', true],
      ],
    );
    assert.equal(plan.todos[0].text, 'Call the client back');

    // A session adds an item at the top meanwhile: the line the phone saw now holds another text, and nothing changes.
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_item', phase, text: 'zero', after: null }]).ok, true);
    assert.match((await call('set-plan-item', [project.id, 'plan', 1, true, 'one'])).error, /The plan changed meanwhile/);
    assert.match((await call('edit-plan-item', [project.id, 'plan', 1, 'uno', 'one'])).error, /The plan changed meanwhile/);
    plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(
      plan.plan.phases[0].items.map((i) => [i.text, i.done]),
      [
        ['zero', false],
        ['one', false],
        ['two', true],
      ],
    );
    // Pulled again, the phone ticks the line where the item is now.
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 2, true, 'one']), { ok: true, text: 'one' });
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 0, true, 'Phase 1: Start']), { ok: true, text: 'Phase 1: Start' }, "a phase's heading");
    assert.match((await call('edit-plan-item', [project.id, 'todos', 0, ' ', 'Call the client back'])).error, /Nothing to save/);
    await assert.rejects(call('edit-plan-item', [project.id, 'todos', 0, 'two\nlines', 'Call the client back']), /Wrong parameter 4/);

    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `no ${name}`);
  } finally {
    t.cleanup();
  }
});

test("a phone's create-project-file of a plan file writes no file once the plan is in the database", async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Created' });
    const call = phoneApi(() => [project.root]);
    for (const name of ['plan-tracker.md', 'todos.md']) {
      assert.equal((await call('create-project-file', [project.id, name])).ok, true);
      assert.equal(fs.existsSync(path.join(project.root, name)), false, `no ${name}`);
    }
    // The plan has no text: what an older phone sends for plan.md goes into the note, each text once.
    assert.equal((await call('create-project-file', [project.id, 'plan.md', '# Plan\n\nFirst.\n'])).ok, true);
    assert.equal(fs.existsSync(path.join(project.root, 'plan.md')), false);
    assert.equal((await call('create-project-file', [project.id, 'plan.md', '# Plan\n\nFirst.\n'])).ok, true);
    assert.equal((await call('create-project-file', [project.id, 'plan.md', 'other'])).ok, true);
    const note = fs.readFileSync(path.join(project.root, 'note.md'), 'utf8');
    assert.equal(note.split('# Plan\n\nFirst.').length, 2, 'once');
    assert.match(note, /\n\nother\n$/);
    // The note is still a file.
    assert.equal((await call('create-project-file', [project.id, 'memory.md'])).created, true);
    assert.equal(fs.existsSync(path.join(project.root, 'memory.md')), true);
  } finally {
    t.cleanup();
  }
});

test("a phone opens the plan's files by their paths: the tracker and the todos read from the database, plan.md empty, none saved", async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Opened' });
    const call = phoneApi(() => [project.root]);
    const phase = 'p';
    assert.equal(
      projects.applyPlanOps(project.id, [
        { op: 'add_phase', text: 'Phase 1: Start', ref: phase },
        { op: 'add_item', phase, text: 'one', done: true },
        { op: 'add_todo', text: 'Call back' },
      ]).ok,
      true,
    );
    // nosemgrep: ajinabraham.njsscan.crypto.crypto_node.node_sha1 -- SHA-1 only names a file's content, as the app's file version does, and secures nothing
    const sha1 = (text) => require('crypto').createHash('sha1').update(text, 'utf8').digest('hex');

    // The plan has no text: plan.md reads empty, and is not saved.
    const read = await call('read-project-file', [project.root, 'plan.md']);
    assert.deepEqual(read, { ok: true, previewType: 'text', content: '', version: sha1(''), readOnly: true });
    const saved = await call('save-project-file', [project.root, 'plan.md', '# Plan\n\nStep two.\n', read.version]);
    assert.equal(saved.ok, false);
    assert.match(saved.error, /keeps no plan text/);
    assert.equal(fs.existsSync(path.join(project.root, 'plan.md')), false, 'no file written');

    const tracker = await call('read-project-file', [project.root, './plan-tracker.md']);
    assert.equal(tracker.readOnly, true);
    assert.match(tracker.content, /^- \[x] one$/m);
    assert.match((await call('read-project-file', [project.root, 'todos.md'])).content, /^- \[ ] Call back$/m);
    const refused = await call('save-project-file', [project.root, 'todos.md', '- [ ] other\n']);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /cannot be saved as text/);

    const chunk = await call('read-project-file-chunk', [project.root, 'plan-tracker.md', 0]);
    assert.match(Buffer.from(chunk.base64, 'base64').toString('utf8'), /^- \[x] one$/m);
    assert.equal((await call('read-project-file-chunk', [project.root, 'plan-tracker.md', 9999])).ok, false);

    assert.deepEqual(await call('locate-file', [path.join(project.root, 'plan-tracker.md')]), { ok: true, root: project.root, relativePath: 'plan-tracker.md', type: 'file' });
    assert.deepEqual(await call('locate-file', ['plan.md', project.root]), { ok: true, root: project.root, relativePath: 'plan.md', type: 'file' });

    // Any other file is the phone's file, as before; a folder the phone may not reach is refused.
    fs.writeFileSync(path.join(project.root, 'notes.md'), 'hello\n');
    assert.equal((await call('read-project-file', [project.root, 'notes.md'])).content, 'hello\n');
    const outside = phoneApi(() => []);
    assert.deepEqual(await outside('read-project-file', [project.root, 'plan.md']), { ok: false, error: 'Not a folder of a project' });
  } finally {
    t.cleanup();
  }
});

test('a project whose plan is still in its files: a phone reads plan.md from the folder', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Unmoved' });
    t.db.setProjectPlanStore(project.id, 'files');
    fs.writeFileSync(path.join(project.root, 'plan.md'), '# On disk\n');
    // Its move fails (the backup cannot be made), so it stays in its files.
    fs.writeFileSync(path.join(project.root, '.axiboard-backup'), 'not a folder');
    const call = phoneApi(() => [project.root]);
    assert.equal((await call('read-project-file', [project.root, 'plan.md'])).content, '# On disk\n');
    assert.equal(projects.planFileAt(path.join(project.root, 'plan.md')), null);
    assert.match((await call('set-plan-item', [project.id, 'plan', 0, true, 'x'])).error, /still in its files/);
  } finally {
    t.cleanup();
  }
});

test('a phone that knows the plan in the database: apply-plan-ops, advertised in the hello; no plan text to get or save', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'New phone' });
    const call = phoneApi(() => [project.root]);
    for (const method of ['get-plan-text', 'save-plan-text', 'resolve-plan-straggler']) await assert.rejects(call(method, [project.id]), /Not available remotely/);

    const added = await call('apply-plan-ops', [
      project.id,
      [
        { op: 'add_phase', text: 'Phase 1', ref: 'a' },
        { op: 'add_item', phase: 'a', text: 'one', ref: 'b' },
        { op: 'add_todo', text: 'later' },
      ],
    ]);
    assert.equal(added.ok, true);
    assert.equal(added.plan.plan.phases[0].items[0].id, added.ids.b);
    const done = await call('apply-plan-ops', [
      project.id,
      [
        { op: 'set_done', id: added.ids.b, done: true },
        { op: 'delete', id: added.plan.todos[0].id },
      ],
    ]);
    assert.deepEqual([done.plan.plan.phases[0].ticked, done.plan.todos.length], [1, 0]);
    // All or none: an unknown id stops the list, and the tick before it is not made.
    assert.match(
      (
        await call('apply-plan-ops', [
          project.id,
          [
            { op: 'set_done', id: added.ids.b, done: false },
            { op: 'delete', id: 'nope' },
          ],
        ])
      ).error,
      /./,
    );
    assert.equal(projects.readProjectPlan(project.id).plan.phases[0].ticked, 1);

    // The remote checks: only these fields, one line of text, at most 200 changes.
    await assert.rejects(call('apply-plan-ops', [project.id, [{ op: 'drop_table' }]]), /Wrong parameter 2/);
    await assert.rejects(call('apply-plan-ops', [project.id, [{ op: 'add_todo', text: 'a\nb' }]]), /Wrong parameter 2/);
    await assert.rejects(call('apply-plan-ops', [project.id, [{ op: 'add_todo', text: 'a', extra: 1 }]]), /Wrong parameter 2/);
    await assert.rejects(call('apply-plan-ops', [project.id, new Array(201).fill({ op: 'add_todo', text: 'a' })]), /Wrong parameter 2/);

    // The hello lists the methods a desktop has: a phone uses these only when they are there.
    const api = createRemoteApi({ getHandler: () => ({ fn: () => null }), localMethods: {} });
    assert.ok(api.capabilities().includes('apply-plan-ops'));
    for (const method of ['get-plan-text', 'save-plan-text', 'resolve-plan-straggler']) assert.equal(api.capabilities().includes(method), false, method);
  } finally {
    t.cleanup();
  }
});

test('a project of 1.5 or earlier keeps its plan files until the move, which reads them into the database with a backup', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Older' });
    // As an older Axiboard left it.
    t.db.getProject(project.id).planStore = 'files';
    fs.writeFileSync(path.join(project.root, 'plan.md'), '# Older plan\n\nShip it.\n');
    fs.writeFileSync(path.join(project.root, 'plan-tracker.md'), '# Older plan tracker\n\n## Phase 1: Build\n- [x] Tables\n- [ ] Store\n');
    fs.writeFileSync(path.join(project.root, 'todos.md'), '# Older todos\n\n- [ ] Icon\n');

    // Its folder away at startup (an unmounted drive): it waits, with no error, and reads as files.
    const away = `${project.root}-away`;
    fs.renameSync(project.root, away);
    assert.deepEqual(projects.migrateAllPlans().waiting, [project.id]);
    let read = projects.readProjectPlan(project.id);
    assert.deepEqual([read.store, read.migrationError], ['files', null]);
    assert.match(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 3 }, true).error, /still in its files/);
    assert.equal(projects.readProjectPlan(project.id).store, 'files', 'read only');
    fs.renameSync(away, project.root);

    // Back, but the backup cannot be made: the move fails, nothing is removed, and the files read as they are.
    const blocker = path.join(project.root, '.axiboard-backup');
    fs.writeFileSync(blocker, 'not a folder');
    read = projects.readProjectPlan(project.id);
    assert.equal(read.store, 'files', 'read from the files, before the move');
    assert.match(read.migrationError, /\.axiboard-backup/);
    assert.equal(read.plan.total, 1);
    assert.equal(projects.readProjectPlan(project.id).store, 'files', 'read only');
    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), true, `${name} kept`);
    assert.equal(projects.readProjectPlan(project.id).store, 'files', 'a failed move is not tried again on each read');
    assert.match(projects.retryPlanMigration(project.id).error, /\.axiboard-backup/);

    // Fixed: the Plan tab's Retry moves it.
    fs.rmSync(blocker);
    assert.equal(projects.retryPlanMigration(project.id).ok, true);
    read = projects.readProjectPlan(project.id);
    assert.equal(read.store, 'db');
    assert.deepEqual(
      read.plan.phases.map((p) => [p.title, p.items.map((i) => [i.text, i.done])]),
      [
        [
          'Phase 1: Build',
          [
            ['Tables', true],
            ['Store', false],
          ],
        ],
      ],
    );
    assert.deepEqual(
      read.todos.map((x) => x.text),
      ['Icon'],
    );
    assert.match(fs.readFileSync(path.join(project.root, 'note.md'), 'utf8'), /## plan\.md, moved here from the project folder \(\d{4}-\d\d-\d\d\)\n\n# Older plan\n\nShip it\.\n$/);
    const backup = path.join(project.root, '.axiboard-backup', fs.readdirSync(path.join(project.root, '.axiboard-backup'))[0]);
    assert.equal(read.backupDir, backup);
    assert.deepEqual(fs.readdirSync(backup).sort(), ['README.md', 'plan-tracker.md', 'plan.md', 'todos.md']);
    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `${name} moved`);
    assert.deepEqual(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 2 }, true), { ok: true, text: 'Store' });

    // Back to the 1.4 files, on request.
    const exported = projects.exportPlanFiles(project.id);
    assert.equal(exported.ok, true);
    assert.equal(fs.readFileSync(path.join(exported.dir, 'plan-tracker.md'), 'utf8'), '# Older plan tracker\n\n## Phase 1: Build\n- [x] Tables\n- [x] Store\n');
    assert.equal(projects.planBackupFolder(project.id).dir, path.join(project.root, '.axiboard-backup'));

    // A deleted project leaves its plan in its folder.
    projects.deleteProject(project.id);
    assert.ok(fs.readdirSync(path.join(project.root, '.axiboard-backup')).some((name) => name.startsWith('removed-project-')));
  } finally {
    t.cleanup();
  }
});

test('a project whose folder was away at startup moves the first time its plan is read once the folder is back', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Away' });
    t.db.getProject(project.id).planStore = 'files';
    fs.writeFileSync(path.join(project.root, 'plan-tracker.md'), '## Phase 1: Later\n- [x] One\n- [ ] Two\n');
    const away = `${project.root}-away`;
    fs.renameSync(project.root, away);
    assert.deepEqual(projects.migrateAllPlans().waiting, [project.id]);
    assert.equal(projects.readProjectPlan(project.id).store, 'files');

    fs.renameSync(away, project.root);
    const read = projects.readProjectPlan(project.id);
    assert.equal(read.store, 'db');
    assert.deepEqual(
      read.plan.phases.map((p) => [p.title, p.items.map((i) => [i.text, i.done])]),
      [
        [
          'Phase 1: Later',
          [
            ['One', true],
            ['Two', false],
          ],
        ],
      ],
    );
    assert.equal(fs.existsSync(path.join(project.root, 'plan-tracker.md')), false, 'moved');
    assert.equal(fs.existsSync(path.join(read.backupDir, 'plan-tracker.md')), true, 'backed up');
    // A change works right away too: it is the database's.
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_todo', text: 'after the move' }]).ok, true);
  } finally {
    t.cleanup();
  }
});

test('the plan watcher reads a plan file a session with the old rules writes, and credits its ticks to the running project session', async (context) => {
  const system = standInWatch(context);
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Watched' });
    projects.applyPlanOps(project.id, [
      { op: 'add_phase', text: 'Phase 1: A', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'one' },
    ]);
    const sent = [];
    const activeSessions = new Map([
      ['s-old', { projectId: project.id, _openedAt: 1, exited: false }],
      ['s-new', { projectId: project.id, _openedAt: 2, exited: false }],
      ['s-other', { projectId: 'someone-else', _openedAt: 3, exited: false }],
      ['s-dead', { projectId: project.id, _openedAt: 4, exited: true }],
    ]);
    projects.initPlanWatch({ activeSessions, send: (channel, ...args) => sent.push([channel, ...args]) });
    try {
      const tracker = path.join(project.root, 'plan-tracker.md');
      fs.writeFileSync(tracker, '## Phase 1: A\n- [x] one\n- [ ] two\n');
      system.fire(project.root, 'plan-tracker.md');
      await waitUntil(() => !fs.existsSync(tracker) && projects.readProjectPlan(project.id).plan.phases[0].items[0].done);
      const read = projects.readProjectPlan(project.id);
      assert.deepEqual(
        read.plan.phases[0].items.map((i) => [i.text, i.done]),
        [
          ['one', true],
          ['two', false],
        ],
      );
      assert.deepEqual(
        read.links.map((l) => [l.itemText, l.sessionId, l.kind]),
        [['one', 's-new', 'ticked']],
        'newest running session of the project',
      );
      assert.ok(sent.some(([channel, id]) => channel === 'project-plan-changed' && id === project.id));
      assert.deepEqual(
        sent.filter(([channel]) => channel === 'project-plan-straggler'),
        [['project-plan-straggler', project.id, { file: 'plan-tracker.md', sessionId: 's-new' }]],
      );
      assert.ok(fs.readdirSync(path.join(project.root, '.axiboard-backup', 'stragglers')).some((name) => name.endsWith('-plan-tracker.md')));

      // A tick made through setPlanItem is the page's, not a session's.
      const before = read.links.length;
      projects.setPlanItem(project.id, { kind: 'plan', lineNo: 2 }, true);
      assert.equal(projects.readProjectPlan(project.id).links.length, before);
    } finally {
      projects.stopPlanWatchers();
    }
  } finally {
    t.cleanup();
  }
});

test('a project says whether its note has text, and the watcher tells the page', async (context) => {
  const system = standInWatch(context);
  const t = setup();
  try {
    const sent = [];
    projects.initPlanWatch({ activeSessions: new Map(), send: (...args) => sent.push(args) });
    try {
      const { project } = await projects.createProject({ name: 'Dotted' });
      assert.equal(project.hasNote, false, 'a new project has no note');
      const note = path.join(project.root, 'note.md');
      const listed = () => projects.buildProjectTree(false).projects.find((p) => p.id === project.id).hasNote;

      for (const [text, expected] of [
        ['', false],
        [' \n\n', false],
        ['# Dotted note\n\n', false],
        ['Call the printer.\n', true],
        ['# Dotted note\n\nCall the printer.\n', true],
      ]) {
        fs.writeFileSync(note, text);
        assert.equal(listed(), expected, JSON.stringify(text));
      }

      const lastIs = (expected) => () => isDeepStrictEqual(sent.at(-1), expected);
      system.fire(project.root, 'note.md');
      await waitUntil(lastIs(['project-note-changed', project.id, true]));
      assert.deepEqual(sent.at(-1), ['project-note-changed', project.id, true]);
      fs.rmSync(note);
      system.fire(project.root, 'note.md');
      await waitUntil(lastIs(['project-note-changed', project.id, false]));
      assert.deepEqual(sent.at(-1), ['project-note-changed', project.id, false]);
      assert.equal(
        sent.some(([channel]) => channel === 'project-plan-changed'),
        false,
        'the note redraws nothing else',
      );
      assert.match(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), /note\.md is the user's own notes pad\. Do not write in it/);
    } finally {
      projects.stopPlanWatchers();
    }
  } finally {
    t.cleanup();
  }
});
