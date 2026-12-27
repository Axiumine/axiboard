// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts, sixth part: the calls on the plan that a project that is not there, a kind that is not known or a text that
// is refused answer, the move of a plan out of its files when it is read or retried, the plans of Claude that are adopted, and the
// watch of the plan files with a watcher that is made up.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

function start(t, { edit, ctx = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-f-'));
  t.after(() => {
    projects.stopPlanWatchers();
    fs.rmSync(root, { recursive: true, force: true });
  });
  const db = makeFakeDb({ global: { projectsRoot: root } });
  if (edit) edit(db);
  const errors = [];
  projects.init({
    db,
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    plansDir: path.join(root, 'plans'),
    ...ctx,
  });
  return { root, db, errors };
}

const NOBODY = { error: 'Project not found' };

test("every call on the plan of a project that is not there says so, a phone's too", async (t) => {
  start(t);
  const calls = [
    () => projects.readProjectPlan(undefined),
    () => projects.setPlanItem('nobody', { kind: 'plan', lineNo: 1 }, true),
    () => projects.editPlanItem('nobody', { kind: 'plan', lineNo: 1 }, 'x'),
    () => projects.appendPlanItem('nobody', 'plan', 'x'),
    () => projects.applyPlanOps('nobody', []),
    () => projects.changePlanLine('nobody', { kind: 'plan', lineNo: 1, expected: 'x' }, { done: true }),
    () => projects.exportPlanFiles('nobody'),
    () => projects.planBackupFolder('nobody'),
    () => projects.adoptPlan('nobody', 'a.md'),
    () => projects.retryPlanMigration('nobody'),
    () => projects.planTools().read('nobody'),
  ];
  for (const call of calls) assert.deepEqual(call(), NOBODY);
  assert.deepEqual(projects.readPlanFile('nobody', 'plan.md'), { ok: false, ...NOBODY });
  assert.deepEqual(projects.savePlanFile('nobody', 'plan.md'), { ok: false, ...NOBODY });
  assert.deepEqual(projects.planTools().applyOps('nobody', [], 's'), { ok: false, ...NOBODY });
  assert.equal(projects.recordPlanLink('nobody', { kind: 'plan', itemText: 'x', sessionId: 's', linkKind: 'started' }), false);
});

test('a line that is not there, a kind that is not known, a text that is empty or too long, and a change that is not a list are each refused', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Planned' });
  assert.equal(
    projects.applyPlanOps(project.id, [
      { op: 'add_phase', text: 'Phase', ref: 'p' },
      { op: 'add_item', phase: 'p', text: 'one' },
    ]).ok,
    true,
  );
  assert.deepEqual(projects.applyPlanOps(project.id, 'all'), { error: 'The changes must be a list.' });
  assert.equal(typeof projects.applyPlanOps(project.id, [{ op: 'nonsense' }]).error, 'string');
  const line = projects.readProjectPlan(project.id).plan.phases[0].items[0].line;
  assert.deepEqual(projects.setPlanItem(project.id, { kind: 'memory', lineNo: 1 }, true), { error: 'Unknown file: memory' });
  assert.deepEqual(projects.setPlanItem(project.id, { kind: 'plan', lineNo: 99 }, true), { error: 'That line is not a checkbox' });
  assert.equal(projects.setPlanItem(project.id, { kind: 'plan', lineNo: line, expected: 'one' }, true).text, 'one');
  assert.match(projects.setPlanItem(project.id, { kind: 'plan', lineNo: line, expected: 'another' }, false).error, /changed meanwhile/);
  assert.deepEqual(projects.editPlanItem(project.id, { kind: 'memory', lineNo: line }, 'x'), { error: 'Unknown file: memory' });
  assert.deepEqual(projects.editPlanItem(project.id, { kind: 'plan', lineNo: line }, ''), { error: 'Nothing to save' });
  assert.deepEqual(projects.editPlanItem(project.id, { kind: 'plan', lineNo: line }, null), { error: 'Nothing to save' });
  assert.match(projects.editPlanItem(project.id, { kind: 'plan', lineNo: line }, 'x'.repeat(5000)).error, /at most/);
  assert.deepEqual(projects.appendPlanItem(project.id, 'memory', 'x'), { error: 'Unknown file: memory' });
  assert.deepEqual(projects.appendPlanItem(project.id, 'todos', undefined), { error: 'Nothing to add' });
  assert.match(projects.appendPlanItem(project.id, 'todos', 'x'.repeat(5000)).error, /at most/);
  assert.deepEqual(projects.appendPlanItem(project.id, 'todos', 'a todo'), { ok: true });
  assert.deepEqual(projects.changePlanLine(project.id, { kind: 'memory', lineNo: line, expected: 'x' }, { done: true }), { error: 'Unknown file: memory' });
});

test('a plan in the files of a phone: a path that is not a plan file of a project in the database is none, and the files are read, not saved', async (t) => {
  start(t);
  const { project } = await projects.createProject({ name: 'Phoned' });
  assert.equal(projects.planFileAt(7), null);
  assert.equal(projects.planFileAt('relative/plan.md'), null);
  assert.equal(projects.planFileAt(path.join(project.root, 'notes.md')), null);
  assert.equal(projects.planFileAt(path.join(project.root, 'sub', 'plan.md')), null);
  assert.deepEqual(projects.planFileAt(path.join(project.root, 'todos.md')), { projectId: project.id, name: 'todos.md' });
  assert.deepEqual(projects.readPlanFile(project.id, 'notes.md'), { ok: false, error: 'Not a plan file: notes.md' });
  assert.equal(projects.readPlanFile(project.id, 'plan.md').content, '');
  assert.match(projects.savePlanFile(project.id, 'plan.md').error, /keeps no plan text/);
  assert.match(projects.savePlanFile(project.id, 'todos.md').error, /cannot be saved as text/);
  assert.match(projects.planBackupFolder(project.id).error, /no backup/);
  assert.equal(projects.exportPlanFiles(project.id).ok, true);
  assert.equal(projects.planBackupFolder(project.id).ok, true);
});

test('a link to a session is kept for a todo, an issue, a GitLab merge request or issue, or a plan, and not without an item or a session', async (t) => {
  const { db } = start(t);
  const { project } = await projects.createProject({ name: 'Linked' });
  assert.equal(projects.recordPlanLink(project.id, { kind: 'todos', itemText: 'a todo', sessionId: 's1', linkKind: 'started' }), true);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'issues', itemText: 'acme/widgets#1', sessionId: 's1', linkKind: 'started' }), true);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'gitlab-mrs', itemText: 'acme/widgets!1', sessionId: 's1', linkKind: 'started' }), true);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'gitlab-issues', itemText: 'acme/widgets#1', sessionId: 's1', linkKind: 'started' }), true);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'plan', itemText: 'a step', sessionId: 's1', linkKind: 'started' }), true);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'plan', itemText: '', sessionId: 's1', linkKind: 'started' }), false);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'plan', itemText: 'a step', sessionId: null, linkKind: 'started' }), false);
  assert.equal(projects.recordPlanLink(project.id, { kind: 'gitlab-nothing', itemText: 'x', sessionId: 's1', linkKind: 'started' }), true, 'a list that is not known is filed with the plan');
  assert.deepEqual(
    db.listPlanLinks(project.id).map((link) => link.file),
    ['todos', 'issues', 'gitlab-mrs', 'gitlab-issues', 'plan', 'plan'],
  );
});

test('a plan of Claude is adopted from the folder of an account that is known, and what cannot be adopted is told', async (t) => {
  const { root } = start(t, { ctx: { claudePlanDirs: () => [path.join(os.tmpdir(), 'axiboard-account-plans')] } });
  const { project } = await projects.createProject({ name: 'Adopting' });
  const plans = path.join(root, 'plans');
  fs.mkdirSync(plans);
  const account = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-account-plans-'));
  t.after(() => fs.rmSync(account, { recursive: true, force: true }));
  assert.match(projects.adoptPlan(project.id, undefined).error, /EISDIR/, 'no name is the folder of the plans');
  assert.deepEqual(projects.adoptPlan(project.id, 'gone.md'), { error: 'That plan file no longer exists' });
  fs.mkdirSync(path.join(plans, 'a-directory.md'));
  assert.match(projects.adoptPlan(project.id, 'a-directory.md').error, /EISDIR/);
  fs.writeFileSync(path.join(plans, 'words.md'), 'Just words, no list.\n');
  assert.match(projects.adoptPlan(project.id, 'words.md').error, /no steps/);
  fs.writeFileSync(path.join(plans, 'good.md'), '## Step\n- do it\n');
  assert.deepEqual(projects.adoptPlan(project.id, 'good.md'), { ok: true, phases: 1 });
  assert.deepEqual(projects.adoptPlan(project.id, 'good.md', { dir: '/not/a/known/folder' }), { ok: true, phases: 1 }, 'a folder that is not known is not read');
});

test('a plan that is still in its files moves when it is read, and a move that cannot be made is told by the retry', async (t) => {
  const { db } = start(t);
  const { project } = await projects.createProject({ name: 'Unmoved' });
  const row = db.rows.projects.find((r) => r.id === project.id);
  row.planStore = 'files';
  fs.writeFileSync(path.join(project.root, 'todos.md'), '- [ ] one\n');
  const getProject = db.getProject;
  let calls = 0;
  db.getProject = (id) => (++calls === 2 ? null : getProject(id));
  assert.equal(projects.readProjectPlan(project.id).store, 'db', 'the plan moved, and the row that was read is the one that stays');
  db.getProject = getProject;

  row.planStore = 'files';
  fs.rmSync(path.join(project.root, '.axiboard-backup'), { recursive: true, force: true });
  fs.writeFileSync(path.join(project.root, 'plan-tracker.md'), '## P\n- [ ] x\n');
  fs.writeFileSync(path.join(project.root, '.axiboard-backup'), 'a file where the backups go');
  assert.match(projects.retryPlanMigration(project.id).error, /ENOTDIR|EEXIST|not a directory/i);
  fs.rmSync(path.join(project.root, '.axiboard-backup'));
  assert.equal(projects.retryPlanMigration(project.id).ok, true);
  row.planStore = 'files';
  fs.rmSync(project.root, { recursive: true });
  assert.equal(projects.readProjectPlan(project.id).store, 'files', 'a folder that is not there is waited for');
  assert.match(projects.retryPlanMigration(project.id).error, /The project folder is not there/);
});

test('the page is told when a plan moves as it is read or retried, and not when nobody listens', async (t) => {
  const { db } = start(t);
  const sent = [];
  projects.initPlanWatch({ send: (...args) => sent.push(args) });
  const { project } = await projects.createProject({ name: 'Told' });
  db.rows.projects.find((r) => r.id === project.id).planStore = 'files';
  assert.equal(projects.readProjectPlan(project.id).store, 'db');
  assert.deepEqual(sent.filter((args) => args[0] === 'project-plan-changed').at(-1), ['project-plan-changed', project.id]);
  sent.length = 0;
  assert.equal(projects.retryPlanMigration(project.id).ok, true);
  assert.deepEqual(sent, [['project-plan-changed', project.id]]);
});

test('without the plan tables nothing of the plan is available, and a project is deleted without a copy of its plan', async (t) => {
  start(t, {
    edit: (db) => {
      delete db.planTransaction;
    },
  });
  const { project } = await projects.createProject({ name: 'Bare' });
  assert.deepEqual(projects.readProjectPlan(project.id), { error: 'The plan is not available.' });
  assert.deepEqual(projects.migrateAllPlans(), { migrated: [], failed: [], waiting: [] });
  assert.equal(projects.deleteProject(project.id).ok, true);
});

test('the plan of a project that is deleted is kept in the data folder when its own folder cannot take it, under the name of its slug, its name or its id', async (t) => {
  const dataDir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-plan-exports-'));
  t.after(() => fs.rmSync(dataDir, { recursive: true, force: true }));
  const before = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = dataDir;
  t.after(() => {
    if (before === undefined) delete process.env.AXIBOARD_DATA_DIR;
    else process.env.AXIBOARD_DATA_DIR = before;
  });
  const { db } = start(t);
  const made = [];
  for (const [name, slug] of [
    ['Slugged', 'slugged'],
    ['Named', ''],
    ['!!!', ''],
  ]) {
    const { project } = await projects.createProject({ name });
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'keep me').ok, true);
    const row = db.rows.projects.find((r) => r.id === project.id);
    row.slug = slug;
    made.push({ id: project.id, root: project.root });
    fs.rmSync(project.root, { recursive: true });
    const deleted = projects.deleteProject(project.id);
    assert.equal(deleted.ok, true);
    assert.ok(deleted.planExport.startsWith(path.join(dataDir, 'plan-exports')));
  }
  const kept = fs.readdirSync(path.join(dataDir, 'plan-exports'));
  for (const prefix of ['slugged-', 'named-', `${made[2].id}-`])
    assert.ok(
      kept.some((name) => name.startsWith(prefix)),
      prefix,
    );
});

/** fs.watch that makes watchers of its own: each has its listener, and says how many times it was closed. */
function fakeWatch(t) {
  const made = [];
  t.mock.method(fs, 'watch', (target, listener) => {
    const watcher = {
      target,
      listener,
      closed: 0,
      closeThrows: false,
      handlers: {},
      on(event, fn) {
        this.handlers[event] = fn;
      },
      close() {
        this.closed++;
        if (this.closeThrows) throw new Error('already closed');
      },
    };
    made.push(watcher);
    return watcher;
  });
  return made;
}

test('a watcher that cannot be closed does not stop the watch of the others: a project that goes, one whose folder goes, and the end of all', async (t) => {
  const made = fakeWatch(t);
  const { db } = start(t);
  const sent = [];
  projects.initPlanWatch({ send: (...args) => sent.push(args) });
  const gone = (await projects.createProject({ name: 'Gone' })).project;
  const lost = (await projects.createProject({ name: 'Lost' })).project;
  projects.refreshPlanWatchers();
  assert.deepEqual(
    made.map((watcher) => watcher.target),
    [gone.root, lost.root],
  );
  made.forEach((watcher) => {
    watcher.closeThrows = true;
  });
  db.rows.projects = db.rows.projects.filter((row) => row.id !== gone.id);
  fs.rmSync(lost.root, { recursive: true });
  projects.refreshPlanWatchers();
  assert.equal(made[0].closed, 1, 'a project that is not there loses its watcher');
  assert.equal(made.length, 2, 'a folder that is not there gets none');
  projects.stopPlanWatchers();
  assert.equal(made[1].closed, 1);
});

test('what the watch of a folder hears: the plan files and the note after a pause, read for the session that started last, and a failure said in the log', async (t) => {
  const made = fakeWatch(t);
  t.mock.timers.enable({ apis: ['setTimeout'] });
  const { db, errors } = start(t);
  const sent = [];
  const { project } = await projects.createProject({ name: 'Heard' });
  const sessions = new Map([
    ['early', { projectId: project.id, _openedAt: 5 }],
    ['late', { projectId: project.id, _openedAt: 9, realSessionId: 'real-late' }],
    ['undated', { projectId: project.id }],
    ['over', { projectId: project.id, exited: true, _openedAt: 99 }],
    ['shell', { projectId: project.id, isPlainTerminal: true, _openedAt: 99 }],
    ['other', { projectId: 'someone-else', _openedAt: 99 }],
  ]);
  projects.initPlanWatch({ send: (...args) => sent.push(args), activeSessions: sessions });
  const [watcher] = made;
  watcher.listener('change', null);
  watcher.listener('change', 'unrelated.txt');
  fs.writeFileSync(path.join(project.root, 'todos.md'), '- [ ] written by an old session\n');
  watcher.listener('change', 'todos.md');
  watcher.listener('change', 'note.md');
  t.mock.timers.tick(300);
  const heard = sent.filter((args) => args[0] === 'project-plan-straggler');
  assert.deepEqual(heard, [['project-plan-straggler', project.id, { file: 'todos.md', sessionId: 'real-late' }]]);
  assert.deepEqual(
    sent.find((args) => args[0] === 'project-note-changed'),
    ['project-note-changed', project.id, false],
  );

  fs.writeFileSync(path.join(project.root, 'todos.md'), '- [ ] written again\n');
  watcher.listener('change', 'todos.md');
  t.mock.timers.tick(300);
  assert.equal(sent.filter((args) => args[0] === 'project-plan-straggler').length, 1, 'a session is named once');

  sessions.clear();
  fs.writeFileSync(path.join(project.root, 'todos.md'), '- [ ] by nobody that runs\n');
  watcher.listener('change', 'todos.md');
  t.mock.timers.tick(300);
  assert.equal(sent.filter((args) => args[0] === 'project-plan-straggler').length, 1, 'no session, nothing to say of one');

  projects.initPlanWatch({ send: () => {} });
  fs.writeFileSync(path.join(project.root, 'todos.md'), '- [ ] without a list of sessions\n');
  watcher.listener('change', 'todos.md');
  t.mock.timers.tick(300);
  assert.equal(fs.existsSync(path.join(project.root, 'todos.md')), false, 'it was read all the same');
  db.getProject = () => {
    throw new Error('the database is closed');
  };
  watcher.listener('change', 'todos.md');
  t.mock.timers.tick(300);
  assert.ok(errors.some((line) => line.includes('[projects] plan watch failed')));
});
