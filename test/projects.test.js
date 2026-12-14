// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { isDeepStrictEqual } = require('util');
const { waitUntil } = require('../testing/wait-until');
const { makeMemoryPlanDb } = require('../testing/memory-plan-db');

const projects = require(srcPaths.file('projects'));

const haveGit = spawnSync('git', ['--version'], { encoding: 'utf8' }).status === 0;

// An in-memory stand-in for the project tables in db.js. Same function names,
// same return shapes, no SQLite (db.js needs Electron's ABI to load).
function makeFakeDb({ global = {} } = {}) {
  const rows = { projects: [], folders: [], tracks: [], schedules: [], scheduleImports: new Set(), settings: new Map(), meta: new Map() };
  const db = {
    rows,
    getSetting: (key) => (key === 'global' ? global : (rows.settings.get(key) ?? null)),
    setSetting: (key, value) => { rows.settings.set(key, value); },
    listSchedules: () => rows.schedules.map(r => ({ ...r })),
    listSchedulesByProject: (projectId) => rows.schedules.filter(r => r.projectId === projectId).map(r => ({ ...r })),
    getSchedule: (id) => { const r = rows.schedules.find(x => x.id === id); return r ? { ...r } : null; },
    insertSchedule: (row) => { rows.schedules.push({ ...row, enabled: row.enabled === false ? 0 : 1, catchUp: row.catchUp ? 1 : 0 }); },
    getImportedScheduleFiles: () => [...rows.scheduleImports],
    importLegacySchedule: (row) => {
      if (rows.scheduleImports.has(row.sourceFile)) return false;
      db.insertSchedule(row);
      rows.scheduleImports.add(row.sourceFile);
      return true;
    },
    updateSchedule: (id, patch) => {
      const r = rows.schedules.find(x => x.id === id);
      if (!r) return 0;
      for (const key of ['name', 'trackId', 'cwd', 'prompt', 'every', 'atHour', 'atMinute', 'weekday', 'cron', 'cli', 'enabled', 'catchUp', 'lastRunAt', 'lastSessionId', 'sessionConfig']) {
        if (key in patch) r[key] = (key === 'enabled' || key === 'catchUp') ? (patch[key] ? 1 : 0) : patch[key];
      }
      return 1;
    },
    deleteSchedule: (id) => { rows.schedules = rows.schedules.filter(x => x.id !== id); },
    recordScheduleRun: (scheduleId, sessionId, at) => {
      const r = rows.schedules.find(x => x.id === scheduleId);
      if (r) { r.lastRunAt = at; r.lastSessionId = sessionId; }
      rows.meta.set(sessionId, { ...(rows.meta.get(sessionId) || {}), scheduleId, scheduledAt: at });
    },
    listProjects: () => rows.projects.map(r => ({ ...r })),
    getProject: (id) => rows.projects.find(r => r.id === id) || null,
    getProjectBySlug: (slug) => rows.projects.find(r => r.slug === slug) || null,
    insertProject: (row) => { rows.projects.push({ ...row, sharedBranch: row.sharedBranch ? 1 : 0 }); },
    updateProject: (id, patch) => {
      const row = rows.projects.find(r => r.id === id);
      if (!row) return 0;
      for (const key of ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'snoozedUntil', 'snoozedAt', 'starred', 'starRank', 'icon', 'modified']) {
        if (key in patch) row[key] = key === 'sharedBranch' || key === 'starred' ? (patch[key] ? 1 : 0) : patch[key];
      }
      return 1;
    },
    deleteProject: (id) => {
      rows.projects = rows.projects.filter(r => r.id !== id);
      rows.folders = rows.folders.filter(f => f.projectId !== id);
      rows.tracks = rows.tracks.filter(t => t.projectId !== id);
      for (const [sid, m] of rows.meta) if (m.projectId === id) rows.meta.set(sid, { projectId: null, trackId: null });
    },
    listProjectFolders: (projectId) => rows.folders.filter(f => f.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder),
    listAllProjectFolders: () => rows.folders.slice(),
    upsertProjectFolder: (row) => {
      const i = rows.folders.findIndex(f => f.projectId === row.projectId && f.path === row.path);
      const clean = { mode: 'in-place', sourcePath: null, branch: null, sortOrder: 0, ...row };
      if (i === -1) rows.folders.push(clean); else rows.folders[i] = clean;
    },
    deleteProjectFolder: (projectId, p) => { rows.folders = rows.folders.filter(f => !(f.projectId === projectId && f.path === p)); },
    listTracks: (projectId) => rows.tracks.filter(t => t.projectId === projectId),
    listAllTracks: () => rows.tracks.slice(),
    getTrack: (id) => rows.tracks.find(t => t.id === id) || null,
    insertTrack: (row) => { rows.tracks.push({ ...row }); },
    updateTrack: (id, patch) => {
      const t = rows.tracks.find(r => r.id === id);
      if (!t) return 0;
      for (const key of ['name', 'cwd', 'cli', 'status', 'sortOrder']) if (key in patch) t[key] = patch[key];
      return 1;
    },
    deleteTrack: (id) => {
      rows.tracks = rows.tracks.filter(t => t.id !== id);
      for (const [sid, m] of rows.meta) if (m.trackId === id) rows.meta.set(sid, { ...m, trackId: null });
      for (const r of rows.schedules) if (r.trackId === id) r.trackId = null;
    },
    setSessionAssignment: (sessionId, projectId, trackId) => { rows.meta.set(sessionId, { projectId, trackId }); },
    setSessionLaunch: (sessionId, launch) => { rows.launches = rows.launches || []; rows.launches.push([sessionId, { ...launch }]); },
    insertPlanLink: (row) => { rows.links = rows.links || []; rows.links.push({ ...row }); },
    listPlanLinks: (projectId) => (rows.links || []).filter(l => l.projectId === projectId),
  };
  // The plan's tables (plan-store.ts), sharing the projects and the links above.
  Object.assign(db, makeMemoryPlanDb({ projects: () => rows.projects, links: () => (rows.links = rows.links || []) }));
  return db;
}

function session(id, projectPath, extra = {}) {
  return { sessionId: id, projectPath, modified: '2026-09-01T00:00:00.000Z', summary: id, ...extra };
}

function setup({ folders = [], global = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-'));
  const db = makeFakeDb({ global: { projectsRoot: root, ...global } });
  let notified = 0;
  projects.init({
    db,
    log: { info() {}, error() {} },
    buildProjectsFromCache: () => folders,
    notifyRendererProjectsChanged: () => { notified++; },
    iconsDir: path.join(root, '.project-icons'),
  });
  return { root, db, notifications: () => notified, cleanup: () => fs.rmSync(root, { recursive: true, force: true }) };
}

function tmpDir(prefix) {
  return fs.mkdtempSync(path.join(os.tmpdir(), prefix));
}

function rm(dir) {
  fs.rmSync(dir, { recursive: true, force: true });
}

function gitIn(repo, ...args) {
  const r = spawnSync('git', args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

/** A throwaway repository with one commit. */
function makeRepo(name = 'axiboard-repo-') {
  const repo = tmpDir(name);
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hello\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

test('slugify lowercases, collapses punctuation, trims and caps length', () => {
  assert.equal(projects.slugify('Website Redesign Launch'), 'website-redesign-launch');
  assert.equal(projects.slugify('  Search → Filters!! '), 'search-filters');
  assert.equal(projects.slugify('café_au lait'), 'caf-au-lait');
  assert.equal(projects.slugify('!!!'), '');
  const long = projects.slugify('a'.repeat(70) + ' tail');
  assert.equal(long.length, 60);
  assert.ok(!long.endsWith('-'));
});

test('uniqueSlug appends -2, -3 while a project uses the slug', () => {
  const t = setup();
  try {
    t.db.rows.projects.push({ id: 'p1', slug: 'bugs' }, { id: 'p2', slug: 'bugs-2' });
    assert.equal(projects.uniqueSlug('Bugs'), 'bugs-3');
    assert.equal(projects.uniqueSlug('!!!'), 'project');
  } finally { t.cleanup(); }
});

test('createProject writes the four files, the rows, and notifies', async () => {
  const t = setup();
  try {
    const repo = tmpDir('axiboard-repo-');
    try {
      const result = await projects.createProject({ name: 'Website upkeep', folders: [{ path: repo }] });
      assert.equal(result.ok, true);
      assert.deepEqual(result.errors, []);
      const p = result.project;
      assert.equal(p.slug, 'website-upkeep');
      assert.equal(p.root, path.join(t.root, 'website-upkeep'));
      assert.equal(p.status, 'active');
      assert.equal(p.sharedBranch, true);
      assert.deepEqual(p.folders.map(f => [f.path, f.mode]), [[repo, 'in-place']]);
      for (const name of ['CLAUDE.md', 'AGENTS.md']) {
        assert.ok(fs.existsSync(path.join(p.root, name)), name + ' exists');
      }
      for (const name of ['plan.md', 'plan-tracker.md', 'todos.md', 'memory.md']) {
        assert.ok(!fs.existsSync(path.join(p.root, name)), name + ' is not made');
      }
      const brief = fs.readFileSync(path.join(p.root, 'CLAUDE.md'), 'utf8');
      assert.match(brief, /^<!-- axiboard:managed -->\n/, 'the managed block leads');
      assert.match(brief, /\n# Website upkeep\n/, 'title inside the block');
      assert.ok(!brief.includes('Edit me.'), 'no placeholder line');
      assert.match(brief, /read_plan/);
      assert.match(brief, /todos/);
      assert.equal(fs.readFileSync(path.join(p.root, 'AGENTS.md'), 'utf8'), brief);
      assert.equal(t.db.getProject(p.id).planStore, 'db', 'a new project keeps its plan in the database');
      assert.equal(t.notifications(), 1);
    } finally { rm(repo); }
  } finally { t.cleanup(); }
});

test('createProject refuses a blank name, a missing folder, an existing root folder, a bad branch', async () => {
  const t = setup();
  try {
    assert.match((await projects.createProject({ name: '   ' })).error, /name/i);
    assert.match((await projects.createProject({ name: 'x', folders: [{ path: '/definitely/not/here' }] })).error, /Not a directory/);
    assert.match((await projects.createProject({ name: 'x', folders: [{ path: 'relative' }] })).error, /absolute/);
    assert.match((await projects.createProject({ name: 'x', folders: [{ path: os.tmpdir(), mode: 'zip' }] })).error, /Unknown folder mode/);
    assert.match((await projects.createProject({ name: 'x', branchName: '-bad' })).error, /Invalid branch name/);
    fs.mkdirSync(path.join(t.root, 'taken'));
    assert.match((await projects.createProject({ name: 'Taken' })).error, /already exists/);
  } finally { t.cleanup(); }
});

test('the note is made empty; a note still holding only the title it was once made with is emptied', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Pad' });
    const note = path.join(project.root, 'note.md');

    const made = projects.createProjectFile(project.id, 'note.md');
    assert.deepEqual(made, { ok: true, filePath: note, created: true });
    assert.equal(fs.readFileSync(note, 'utf8'), '', 'nothing written in a new note');

    // A note made by an older version: the generated title and nothing else.
    fs.writeFileSync(note, '# Pad note\n\n');
    assert.deepEqual(projects.createProjectFile(project.id, 'note.md'), { ok: true, filePath: note, created: false });
    assert.equal(fs.readFileSync(note, 'utf8'), '', 'the old generated title is taken away');

    // Anything the user wrote stays, the old title included.
    fs.writeFileSync(note, '# Pad note\n\nCall the printer.\n');
    projects.createProjectFile(project.id, 'note.md');
    assert.equal(fs.readFileSync(note, 'utf8'), '# Pad note\n\nCall the printer.\n');

    // The agent's memory keeps its title.
    projects.createProjectFile(project.id, 'memory.md');
    assert.equal(fs.readFileSync(path.join(project.root, 'memory.md'), 'utf8'), '# Pad memory\n\n');
    // The plan's files are not made: the plan is in the database.
    assert.deepEqual(projects.createProjectFile(project.id, 'todos.md'), { ok: true, filePath: path.join(project.root, 'todos.md'), created: false, inDatabase: true });
    assert.equal(fs.existsSync(path.join(project.root, 'todos.md')), false);
    // The plan has no text: a phone's new plan.md goes into the note, not lost.
    fs.writeFileSync(note, '');
    projects.createProjectFile(project.id, 'plan.md', '# Pad plan\n\nFirst the printer.\n');
    assert.match(fs.readFileSync(note, 'utf8'), /^## plan\.md sent on \d{4}-\d\d-\d\d\n\n# Pad plan\n\nFirst the printer\.\n$/);
    assert.equal(fs.existsSync(path.join(project.root, 'plan.md')), false);
  } finally { t.cleanup(); }
});

test('snooze: a wake time in the future, kept as an overlay on an active project', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Later' });
    assert.equal(project.snoozedUntil, null);
    assert.equal(projects.updateProject(project.id, { snoozedUntil: 'soon' }).error, 'Wake time must be an ISO date');
    assert.equal(projects.updateProject(project.id, { snoozedUntil: new Date(Date.now() - 1000).toISOString() }).error, 'Wake time must be in the future');

    const wake = new Date(Date.now() + 60 * 60 * 1000).toISOString();
    const snoozed = projects.updateProject(project.id, { snoozedUntil: wake }).project;
    assert.equal(snoozed.snoozedUntil, wake);
    assert.ok(snoozed.snoozedAt, 'snoozedAt is stamped');
    assert.equal(snoozed.status, 'active', 'snooze does not change the status');

    const again = projects.updateProject(project.id, { snoozedUntil: wake }).project;
    assert.equal(again.snoozedAt, snoozed.snoozedAt, 'the same wake time keeps the original snoozedAt');
    const later = new Date(Date.now() + 2 * 60 * 60 * 1000).toISOString();
    assert.equal(projects.updateProject(project.id, { snoozedUntil: later }).project.snoozedUntil, later);

    const done = projects.updateProject(project.id, { status: 'done' }).project;
    assert.equal(done.snoozedUntil, null, 'finishing a project ends its snooze');
    assert.equal(done.snoozedAt, null);
    assert.equal(projects.updateProject(project.id, { snoozedUntil: wake }).error, 'A finished project cannot be snoozed');

    projects.updateProject(project.id, { status: 'active', snoozedUntil: wake });
    const woken = projects.updateProject(project.id, { snoozedUntil: null }).project;
    assert.equal(woken.snoozedUntil, null);
    assert.equal(woken.snoozedAt, null);
  } finally { t.cleanup(); }
});

test('a star: kept on the project, without touching its modified time', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Favourite' });
    assert.equal(project.starred, false, 'a new project has no star');
    const starred = projects.updateProject(project.id, { starred: true }).project;
    assert.equal(starred.starred, true);
    assert.equal(starred.modified, project.modified, 'a star is not work on the project');
    assert.equal(projects.buildProjectTree(false).projects.find(p => p.id === project.id).starred, true, 'the tree carries it to the sidebar and the phone');
    assert.equal(projects.updateProject(project.id, { starred: false }).project.starred, false);
    const renamed = projects.updateProject(project.id, { name: 'Favourite 2', starred: true }).project;
    assert.equal(renamed.starred, true);
    assert.equal(renamed.name, 'Favourite 2');
  } finally { t.cleanup(); }
});

test('starred projects keep the order they are dragged into; unstarring forgets the place', async () => {
  const t = setup();
  try {
    const ids = [];
    for (const name of ['One', 'Two', 'Three']) {
      const { project } = await projects.createProject({ name });
      projects.updateProject(project.id, { starred: true });
      ids.push(project.id);
    }
    const [one, two, three] = ids;
    const rank = id => projects.buildProjectTree(false).projects.find(p => p.id === id).starRank;
    assert.deepEqual(ids.map(rank), [null, null, null], 'no place until the first drag');

    const before = t.notifications();
    const modified = projects.buildProjectTree(false).projects.find(p => p.id === one).modified;
    assert.deepEqual(projects.setStarredOrder([three, one, two]), { ok: true });
    assert.deepEqual(ids.map(rank), [1, 2, 0]);
    assert.ok(t.notifications() > before, 'the window and the phones read the projects again');
    assert.equal(projects.buildProjectTree(false).projects.find(p => p.id === one).modified, modified, 'an order is not work on the project');

    projects.updateProject(one, { starred: false });
    assert.equal(rank(one), null);
    projects.updateProject(one, { starred: true });
    assert.equal(rank(one), null, 'starred again, it goes after the ordered ones');
    projects.updateProject(two, { name: 'Two again', starred: true });
    assert.equal(rank(two), 2, 'a patch that keeps the star keeps the place');

    assert.match(projects.setStarredOrder(['nope']).error, /unknown project/i);
    assert.match(projects.setStarredOrder('x').error, /list/i);
  } finally { t.cleanup(); }
});

test('updateProject, attach/detach, deleteProject keep the folder on disk', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Auth refactor' });
    assert.equal(projects.updateProject(project.id, { status: 'bogus' }).error, 'Unknown status: bogus');
    const updated = projects.updateProject(project.id, { name: 'Auth refactor v2', status: 'done', sharedBranch: false, branchName: ' auth ' });
    assert.equal(updated.project.name, 'Auth refactor v2');
    assert.equal(updated.project.status, 'done');
    assert.equal(updated.project.sharedBranch, false);
    assert.equal(updated.project.branchName, 'auth');
    assert.equal(updated.project.slug, 'auth-refactor', 'slug does not follow a rename');

    const attached = (await projects.attachFolder(project.id, { path: os.tmpdir() })).project;
    assert.equal(attached.folders.length, 1);
    assert.equal((await projects.attachFolder(project.id, { path: os.tmpdir() })).project.folders.length, 1, 'idempotent');
    const detached = await projects.detachFolder(project.id, path.resolve(os.tmpdir()));
    assert.equal(detached.project.folders.length, 0);
    assert.equal(detached.worktreeRemoved, false);

    const removed = projects.deleteProject(project.id);
    assert.equal(removed.ok, true);
    assert.equal(removed.root, project.root);
    assert.ok(fs.existsSync(project.root), 'folder survives removal');
    assert.equal(projects.deleteProject(project.id).error, 'Project not found');
  } finally { t.cleanup(); }
});

test('modules hear when a folder joins or leaves a project; a move is a leave and a join', async () => {
  const t = setup();
  const seen = [];
  // Listeners stay for the module's life: this one only records.
  projects.onFolderChange((e) => seen.push(e));
  projects.onFolderChange(() => { throw new Error('a listener that fails does not stop the others'); });
  const repo = tmpDir('axiboard-events-repo-');
  const wt = tmpDir('axiboard-events-wt-');
  const movedTo = `${wt}-moved`;
  try {
    const { project } = await projects.createProject({ name: 'Events' });
    await projects.attachFolder(project.id, { path: repo });
    await projects.registerWorktreeFolder(project.id, { path: wt, sourcePath: repo, branch: 'feat/x' });
    fs.renameSync(wt, movedTo);
    await projects.moveFolderPath(project.id, wt, movedTo);
    await projects.detachFolder(project.id, path.resolve(repo));
    projects.deleteProject(project.id);
    assert.deepEqual(seen.map(e => [e.projectId === project.id, e.change, e.folder.path, e.folder.mode, e.folder.sourcePath, e.folder.branch]), [
      [true, 'attached', path.resolve(repo), 'in-place', null, null],
      [true, 'attached', path.resolve(wt), 'worktree', path.resolve(repo), 'feat/x'],
      [true, 'detached', path.resolve(wt), 'worktree', path.resolve(repo), 'feat/x'],
      [true, 'attached', path.resolve(movedTo), 'worktree', path.resolve(repo), 'feat/x'],
      [true, 'detached', path.resolve(repo), 'in-place', null, null],
      [true, 'detached', path.resolve(movedTo), 'worktree', path.resolve(repo), 'feat/x'],
    ]);
  } finally { rm(repo); rm(movedTo); t.cleanup(); }
});

test('a new project is announced before its folders join it', async () => {
  const t = setup();
  const heard = [];
  projects.onProjectCreated((e) => heard.push(['created', e.projectId]));
  projects.onProjectCreated(() => { throw new Error('a listener that fails does not stop the creation'); });
  projects.onFolderChange((e) => heard.push([e.change, e.projectId, e.folder.path, e.folder.mode]));
  const a = tmpDir('axiboard-created-a-');
  const b = tmpDir('axiboard-created-b-');
  try {
    const { project, errors } = await projects.createProject({ name: 'Created', folders: [{ path: a }, { path: b }] });
    assert.deepEqual(errors, []);
    assert.deepEqual(heard, [
      ['created', project.id],
      ['attached', project.id, path.resolve(a), 'in-place'],
      ['attached', project.id, path.resolve(b), 'in-place'],
    ]);
    projects.deleteProject(project.id);
  } finally { rm(a); rm(b); t.cleanup(); }
});

test('projectForCwd matches the root and nested paths, not a sibling with a common prefix', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'foo' });
    fs.mkdirSync(path.join(t.root, 'foobar'));
    assert.equal(projects.projectForCwd(project.root)?.id, project.id);
    assert.equal(projects.projectForCwd(path.join(project.root, 'repos', 'x'))?.id, project.id);
    assert.equal(projects.projectForCwd(path.join(t.root, 'foobar')), null);
    assert.equal(projects.projectForCwd('/somewhere/else'), null);
    assert.equal(projects.projectForCwd(''), null);
  } finally { t.cleanup(); }
});

test('buildProjectTree files by explicit id, then by cwd, and leaves the rest out', async () => {
  const t = setup();
  try {
    const { project: a } = await projects.createProject({ name: 'A' });
    const { project: b } = await projects.createProject({ name: 'B' });
    t.db.rows.tracks.push({ id: 'trk', projectId: a.id, name: 'Build', cwd: null, cli: null, status: 'active', sortOrder: 0, created: '2026-09-01T00:00:00.000Z' });
    const folders = [
      { projectPath: '/repo/one', sessions: [
        session('s-explicit', '/repo/one', { projectId: a.id, modified: '2026-09-03T00:00:00.000Z' }),
        session('s-track', '/repo/one', { projectId: a.id, trackId: 'trk' }),
        session('s-stale-track', '/repo/one', { projectId: a.id, trackId: 'gone' }),
        session('s-none', '/repo/one'),
      ] },
      { projectPath: path.join(b.root, 'repos', 'x'), sessions: [
        session('s-cwd', path.join(b.root, 'repos', 'x'), { modified: '2026-09-02T00:00:00.000Z' }),
        // explicit id wins over the folder it sits in
        session('s-cwd-but-explicit', path.join(b.root, 'repos', 'x'), { projectId: a.id }),
      ] },
      { projectPath: '/repo/one', sessions: [ session('s-stale-project', '/repo/one', { projectId: 'deleted' }) ] },
    ];
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => folders, notifyRendererProjectsChanged() {} });

    const tree = projects.buildProjectTree(false);
    const byName = Object.fromEntries(tree.projects.map(p => [p.name, p]));
    assert.deepEqual(byName.A.sessions.map(s => s.sessionId), ['s-explicit', 's-stale-track', 's-cwd-but-explicit']);
    assert.deepEqual(byName.A.tracks[0].sessions.map(s => s.sessionId), ['s-track']);
    assert.deepEqual(byName.B.sessions.map(s => s.sessionId), ['s-cwd']);
    assert.equal(byName.A.sessionCount, 4);
    assert.equal(byName.A.lastActivity, '2026-09-03T00:00:00.000Z');
    assert.deepEqual(tree.projects.map(p => p.name), ['A', 'B'], 'most recent activity first');
  } finally { t.cleanup(); }
});

test("a project's picture: set, sent to a phone, replaced, removed", async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Pictured' });
    assert.equal(project.icon, null);
    assert.equal(project.iconUrl, null);
    // A PNG as far as it is checked: signature and a 256 × 256 IHDR.
    const png = (filler) => {
      const bytes = Buffer.alloc(33, filler);
      Buffer.from('89504e470d0a1a0a0000000d49484452', 'hex').copy(bytes);
      bytes.writeUInt32BE(256, 16);
      bytes.writeUInt32BE(256, 20);
      return bytes.toString('base64');
    };
    const dir = path.join(t.root, '.project-icons');

    const before = t.notifications();
    const set = projects.setProjectIcon(project.id, png(1)).project;
    assert.match(set.icon, /^[0-9a-f]{16}$/);
    assert.match(set.iconUrl, /^file:.*\.png$/);
    assert.equal(set.modified, project.modified, 'a picture is not work on the project');
    assert.equal(t.notifications(), before + 1);
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: set.icon, dataUrl: `data:image/png;base64,${png(1)}` });

    const replaced = projects.setProjectIcon(project.id, png(2)).project;
    assert.notEqual(replaced.icon, set.icon);
    assert.deepEqual(fs.readdirSync(dir), [`${project.id}-${replaced.icon}.png`]);

    assert.match(projects.setProjectIcon(project.id, 'bm90IGEgcG5n').error, /256 × 256 PNG/);
    assert.match(projects.setProjectIcon(project.id, undefined).error, /icon/);
    assert.equal(projects.updateProject(project.id, { icon: 'x' }).project.icon, replaced.icon, 'only setProjectIcon changes it');
    assert.equal(projects.setProjectIcon('nope', png(1)).error, 'Project not found');
    assert.equal(projects.projectIcon('nope').error, 'Project not found');

    const removed = projects.setProjectIcon(project.id, null).project;
    assert.equal(removed.icon, null);
    assert.deepEqual(fs.readdirSync(dir), []);
    assert.deepEqual(projects.projectIcon(project.id), { ok: true, icon: null, dataUrl: null });

    projects.setProjectIcon(project.id, png(3));
    fs.rmSync(dir, { recursive: true, force: true });
    assert.equal(projects.buildProjectTree(false).projects[0].icon, null, 'a lost file leaves the initials');

    projects.setProjectIcon(project.id, png(3));
    projects.deleteProject(project.id);
    assert.deepEqual(fs.readdirSync(dir), [], 'removing the project removes its picture');
  } finally { t.cleanup(); }
});

test('done projects sort after active ones', async () => {
  const t = setup();
  try {
    const { project: old } = await projects.createProject({ name: 'Old' });
    await projects.createProject({ name: 'New' });
    projects.updateProject(old.id, { status: 'done' });
    const tree = projects.buildProjectTree(false);
    assert.deepEqual(tree.projects.map(p => [p.name, p.status]), [['New', 'active'], ['Old', 'done']]);
  } finally { t.cleanup(); }
});

test('assignSession validates the project and the track, and can clear', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'P' });
    t.db.rows.tracks.push({ id: 'trk', projectId: project.id, name: 'T', created: 'x' });
    t.db.rows.tracks.push({ id: 'other', projectId: 'someone-else', name: 'T', created: 'x' });
    assert.equal(projects.assignSession('s1', 'nope', null).error, 'Project not found');
    assert.match(projects.assignSession('s1', project.id, 'other').error, /Track not found/);
    assert.equal(projects.assignSession('s1', project.id, 'trk').ok, true);
    assert.deepEqual(t.db.rows.meta.get('s1'), { projectId: project.id, trackId: 'trk' });
    assert.equal(projects.assignSession('s1', null, null).ok, true);
    assert.deepEqual(t.db.rows.meta.get('s1'), { projectId: null, trackId: null });
  } finally { t.cleanup(); }
});

test('recordLaunchAssignment ignores unknown projects and mismatched tracks', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'P' });
    t.db.rows.tracks.push({ id: 'trk', projectId: 'elsewhere', name: 'T', created: 'x' });
    assert.equal(projects.recordLaunchAssignment('s1', { projectId: 'nope' }), null);
    assert.equal(projects.recordLaunchAssignment('s1', {}), null);
    assert.deepEqual(projects.recordLaunchAssignment('s1', { projectId: project.id, trackId: 'trk' }), { projectId: project.id, trackId: null });
    assert.deepEqual(t.db.rows.meta.get('s1'), { projectId: project.id, trackId: null });
  } finally { t.cleanup(); }
});

test('a launch records its parent and squad', () => {
  const t = setup();
  try {
    assert.equal(projects.recordSessionLaunch('child', { launchedBy: 'parent', squadId: 'sq1', squadName: 'codex-1' }), true);
    assert.deepEqual(t.db.rows.launches, [['child', { launchedBy: 'parent', squadId: 'sq1', squadName: 'codex-1' }]]);
  } finally { t.cleanup(); }
});

test('the first session of a squad has no parent and is recorded all the same', () => {
  const t = setup();
  try {
    assert.equal(projects.recordSessionLaunch('first', { squadId: 'sq1', squadName: 'claude-1' }), true);
    assert.deepEqual(t.db.rows.launches, [['first', { launchedBy: null, squadId: 'sq1', squadName: 'claude-1' }]]);
  } finally { t.cleanup(); }
});

test('a launch without a session id or without any value is not recorded', () => {
  const t = setup();
  try {
    assert.equal(projects.recordSessionLaunch('', { launchedBy: 'parent' }), false);
    assert.equal(projects.recordSessionLaunch(null, { launchedBy: 'parent' }), false);
    assert.equal(projects.recordSessionLaunch('s', {}), false);
    assert.equal(projects.recordSessionLaunch('s', { launchedBy: '', squadId: null }), false);
    assert.equal(projects.recordSessionLaunch('s'), false);
    assert.equal(projects.recordSessionLaunch('s', 'parent'), false);
    assert.equal(t.db.rows.launches, undefined);
  } finally { t.cleanup(); }
});

test('createTrack validates the project, name, folder and CLI', async () => {
  const t = setup();
  try {
    projects.init({
      db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [],
      notifyRendererProjectsChanged() {}, isHarnessId: (id) => id === 'claude' || id === 'codex',
    });
    const repo = tmpDir('axiboard-repo-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: repo }] });
      assert.equal(projects.createTrack('nope', { name: 'Build' }).error, 'Project not found');
      assert.match(projects.createTrack(project.id, { name: '  ' }).error, /name/i);
      assert.match(projects.createTrack(project.id, { name: 'Build', cwd: os.tmpdir() }).error, /inside/);
      assert.match(projects.createTrack(project.id, { name: 'Build', cwd: 'relative' }).error, /absolute/);
      assert.match(projects.createTrack(project.id, { name: 'Build', cli: 'gemini' }).error, /Unknown CLI/);

      const root = projects.createTrack(project.id, { name: 'Plan' });
      assert.equal(root.ok, true);
      assert.equal(root.track.cwd, null, 'no cwd means the project default');
      assert.equal(root.track.cli, null);
      assert.equal(root.track.sortOrder, 0);

      const sub = path.join(repo, 'packages', 'web');
      fs.mkdirSync(sub, { recursive: true });
      const build = projects.createTrack(project.id, { name: 'Build', cwd: sub, cli: 'codex' });
      assert.equal(build.ok, true);
      assert.equal(build.track.cwd, sub, 'inside an attached folder is allowed');
      assert.equal(build.track.cli, 'codex');
      assert.equal(build.track.sortOrder, 1);

      const inRoot = projects.createTrack(project.id, { name: 'Notes', cwd: project.root });
      assert.equal(inRoot.ok, true);
      assert.deepEqual(build.project.tracks.map(x => x.name), ['Plan', 'Build']);
    } finally { rm(repo); }
  } finally { t.cleanup(); }
});

test('updateTrack and deleteTrack; deleting keeps sessions in the project', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Feature' });
    const { track } = projects.createTrack(project.id, { name: 'Build' });
    assert.equal(projects.updateTrack('nope', { name: 'x' }).error, 'Track not found');
    assert.match(projects.updateTrack(track.id, { name: ' ' }).error, /name/i);
    assert.match(projects.updateTrack(track.id, { cwd: os.tmpdir() }).error, /inside/);
    assert.equal(projects.updateTrack(track.id, { status: 'later' }).error, 'Unknown status: later');
    const updated = projects.updateTrack(track.id, { name: 'Build v2', status: 'done', cwd: project.root, cli: '' }).track;
    assert.equal(updated.name, 'Build v2');
    assert.equal(updated.status, 'done');
    assert.equal(updated.cwd, project.root);
    assert.equal(updated.cli, null);

    projects.assignSession('s1', project.id, track.id);
    projects.assignSession('s2', project.id, null);
    const removed = projects.deleteTrack(track.id);
    assert.equal(removed.ok, true);
    assert.equal(removed.projectId, project.id);
    assert.deepEqual(t.db.rows.meta.get('s1'), { projectId: project.id, trackId: null }, 'session stays in the project');
    assert.deepEqual(t.db.rows.meta.get('s2'), { projectId: project.id, trackId: null });
    assert.equal(projects.deleteTrack(track.id).error, 'Track not found');
  } finally { t.cleanup(); }
});

test('the brief uses absolute paths and keeps its attached-folder list current', async () => {
  const t = setup();
  try {
    const a = tmpDir('axiboard-repo-a-');
    const b = tmpDir('axiboard-repo-b-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: a }] });
      const claudeMd = path.join(project.root, 'CLAUDE.md');
      const agentsMd = path.join(project.root, 'AGENTS.md');
      let brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(brief.includes(`Project folder: ${project.root}`));
      assert.ok(brief.includes(path.join(project.root, 'note.md')), 'note path is absolute');
      assert.ok(!brief.includes('./'), 'no relative paths');
      assert.match(brief, /read_plan reads them/, 'the plan is read with the tools');
      assert.doesNotMatch(brief, /edit_plan/, 'the plan has no text to edit');
      assert.match(brief, /update_plan adds, ticks, edits, moves and deletes/);
      assert.match(brief, /The plan has no free text/);
      assert.match(brief, /Never create or edit plan\.md, plan-tracker\.md or todos\.md/, 'the old files are not written');
      assert.match(brief, /Without\n?\s*Axiboard's tools/, 'and not without the tools either');
      assert.match(brief, /only when the user brings up the plan/, 'not read unprompted');
      assert.match(brief, /not again before each task/, 'not re-read every turn');
      assert.ok(brief.includes(path.join(project.root, 'memory.md')), 'memory file named');
      assert.match(brief, /does not belong in the todos as well/, 'plan items are not duplicated as todos');
      assert.match(brief, /create it when you first need it/);
      assert.ok(brief.includes(`- ${path.resolve(a)}`), 'attached folder listed');
      assert.ok(brief.includes('read its own instructions'), 'tells the agent to read the folder\'s own md');
      assert.equal(fs.readFileSync(agentsMd, 'utf8'), brief);

      // The user's own edits outside the managed block survive a resync.
      fs.writeFileSync(claudeMd, '# My own heading\nMy notes.\n\n' + brief, 'utf8');
      await projects.attachFolder(project.id, { path: b });
      brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(brief.startsWith('# My own heading\nMy notes.'), 'user text kept');
      assert.ok(brief.includes(`- ${path.resolve(a)}`) && brief.includes(`- ${path.resolve(b)}`), 'both folders listed');
      assert.equal((brief.match(/<!-- axiboard:managed -->/g) || []).length, 1, 'one managed block');

      await projects.detachFolder(project.id, path.resolve(a));
      brief = fs.readFileSync(claudeMd, 'utf8');
      assert.ok(!brief.includes(`- ${path.resolve(a)}`));
      assert.ok(brief.includes(`- ${path.resolve(b)}`));

      // A brief whose block was deleted gets it back at the top, the user's
      // own text kept below it.
      fs.writeFileSync(agentsMd, '# Rewritten by hand\n', 'utf8');
      await projects.detachFolder(project.id, path.resolve(b));
      const agents = fs.readFileSync(agentsMd, 'utf8');
      assert.ok(agents.startsWith('<!-- axiboard:managed -->'), 'block restored at the top');
      assert.ok(agents.includes('No folders are attached yet'));
      assert.ok(agents.includes('# Rewritten by hand'), 'hand-written text kept');
    } finally { rm(a); rm(b); }
  } finally { t.cleanup(); }
});

test('brief sync removes duplicates without losing user notes', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Current title' });
    const current = projects.defaultBrief(project.name, project.root);
    for (const original of [current, current + current, current + 'My notes between blocks.\n' + current, current.replace(/\n/g, '\r\n')]) {
      for (const file of ['CLAUDE.md', 'AGENTS.md']) {
        fs.writeFileSync(path.join(project.root, file), 'My leading notes.\n' + original + 'My trailing notes.\n');
      }
      await projects.syncProjectBrief(project.id);
      for (const file of ['CLAUDE.md', 'AGENTS.md']) {
        const result = fs.readFileSync(path.join(project.root, file), 'utf8');
        assert.equal((result.match(/<!-- axiboard:managed -->/g) || []).length, 1);
        assert.equal((result.match(/<!-- \/axiboard:managed -->/g) || []).length, 1);
        assert.ok(result.includes(current));
        assert.ok(result.startsWith('My leading notes.\n'));
        assert.ok(result.includes('My trailing notes.'));
        if (original.includes('My notes between blocks.')) assert.ok(result.includes('My notes between blocks.'));
        await projects.syncProjectBrief(project.id);
        assert.equal(fs.readFileSync(path.join(project.root, file), 'utf8'), result, 'repeat sync is unchanged');
      }
    }
  } finally {
    t.cleanup();
  }
});
test('defaultCwd is validated, and detaching a folder resets cwds that pointed into it', async () => {
  const t = setup();
  try {
    const repo = tmpDir('axiboard-repo-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: repo }] });
      assert.equal(project.defaultCwd, null, 'sessions start in the project folder by default');
      assert.match(projects.updateProject(project.id, { defaultCwd: os.tmpdir() }).error, /inside/);
      assert.equal(projects.updateProject(project.id, { defaultCwd: path.resolve(repo) }).project.defaultCwd, path.resolve(repo));
      assert.equal(projects.updateProject(project.id, { defaultCwd: '' }).project.defaultCwd, null);
      projects.updateProject(project.id, { defaultCwd: path.resolve(repo) });
      const { track } = projects.createTrack(project.id, { name: 'Build', cwd: path.resolve(repo) });
      const after = (await projects.detachFolder(project.id, path.resolve(repo))).project;
      assert.equal(after.defaultCwd, null, 'project default falls back to the project folder');
      assert.equal(after.tracks.find(x => x.id === track.id).cwd, null, 'track falls back too');
    } finally { rm(repo); }
  } finally { t.cleanup(); }
});

test('launchContext adds the project folder and every attached folder the cwd is not in', async () => {
  const t = setup();
  try {
    const a = tmpDir('axiboard-repo-a-');
    const b = tmpDir('axiboard-repo-b-');
    try {
      const { project } = await projects.createProject({ name: 'Feature', folders: [{ path: a }, { path: b }] });
      const A = path.resolve(a), B = path.resolve(b), R = project.root;
      assert.deepEqual(projects.launchContext(project.id, R).addDirs, [A, B], 'from the project folder: every repo');
      assert.deepEqual(projects.launchContext(project.id, A).addDirs, [R, B], 'from a repo: the project folder and the other repo');
      assert.deepEqual(projects.launchContext(project.id, path.join(A, 'sub', 'dir')).addDirs, [R, A, B], 'from inside a repo: the repo itself too, so the whole repo is editable');
      assert.deepEqual(projects.launchContext(project.id, '/somewhere/else').addDirs, [R, A, B]);
      assert.deepEqual(projects.launchContext(project.id, R).env, { CLAUDE_CODE_ADDITIONAL_DIRECTORIES_CLAUDE_MD: '1' });
      assert.equal(projects.launchContext(project.id, R).worktree, false);
      assert.equal(projects.launchContext('nope', R), null);

      const { project: bare } = await projects.createProject({ name: 'Bare' });
      assert.deepEqual(projects.launchContext(bare.id, bare.root), { addDirs: [], env: {}, worktree: false });

      assert.equal(projects.mergeAddDirs('', [A]), A);
      assert.equal(projects.mergeAddDirs(' /x , ' + A, [A, B]), `/x,${A},${B}`);
      assert.equal(projects.mergeAddDirs(undefined, []), '');
    } finally { rm(a); rm(b); }
  } finally { t.cleanup(); }
});

test('a new project starts with local.sh; a template\'s own one is kept', async () => {
  const t = setup();
  const tplRoot = tmpDir('axiboard-tpl-');
  try {
    const { project } = await projects.createProject({ name: 'Env basics' });
    const text = fs.readFileSync(path.join(project.root, 'local.sh'), 'utf8');
    assert.equal(text, '#!/bin/bash\n\n\n');
    assert.equal(text.split('\n')[0], '#!/bin/bash', 'the shebang is the first line');

    fs.mkdirSync(path.join(tplRoot, 'withenv'));
    fs.writeFileSync(path.join(tplRoot, 'withenv', 'template.json'), JSON.stringify({ name: 'With env', tracks: [] }));
    fs.writeFileSync(path.join(tplRoot, 'withenv', 'local.sh'), '#!/bin/bash\nexport FROM_TEMPLATE=1\n');
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [], notifyRendererProjectsChanged() {}, templatesDir: tplRoot });
    const { project: fromTemplate } = await projects.createProject({ name: 'Templated', template: 'withenv' });
    assert.equal(fs.readFileSync(path.join(fromTemplate.root, 'local.sh'), 'utf8'), '#!/bin/bash\nexport FROM_TEMPLATE=1\n');
  } finally { rm(tplRoot); t.cleanup(); }
});

test('the startup pass gives an older project its local.sh and leaves an edited one alone', async () => {
  const t = setup();
  try {
    const { project: older } = await projects.createProject({ name: 'Older' });
    const { project: edited } = await projects.createProject({ name: 'Edited' });
    fs.rmSync(path.join(older.root, 'local.sh'));
    fs.writeFileSync(path.join(edited.root, 'local.sh'), '#!/bin/bash\nexport MINE=1\n');
    t.db.rows.projects.push({ id: 'gone', name: 'Gone', slug: 'gone', root: path.join(t.root, 'not-on-disk') });
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(older.root, 'local.sh'), 'utf8'), '#!/bin/bash\n\n\n');
    assert.equal(fs.readFileSync(path.join(edited.root, 'local.sh'), 'utf8'), '#!/bin/bash\nexport MINE=1\n');
    assert.ok(!fs.existsSync(path.join(t.root, 'not-on-disk')), 'a missing project folder is not made');
  } finally { t.cleanup(); }
});

test('envFilesFor: the project folder loads only its own file, an attached folder the project\'s and then its own', async () => {
  const t = setup();
  const a = tmpDir('axiboard-repo-a-');
  const b = tmpDir('axiboard-repo-b-');
  const c = tmpDir('axiboard-repo-c-');
  try {
    const { project } = await projects.createProject({ name: 'Layers', folders: [{ path: a }, { path: b }, { path: c }] });
    const R = project.root;
    const env = (dir) => path.join(dir, 'local.sh');
    for (const dir of [a, b]) fs.writeFileSync(env(dir), '#!/bin/bash\n');
    fs.mkdirSync(path.join(R, 'notes'));
    fs.mkdirSync(path.join(a, 'src', 'deep'), { recursive: true });

    assert.deepEqual(await projects.envFilesFor(project.id, R), [env(R)], 'the project folder: only the project, even with three folders that have one');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(R, 'notes')), [env(R)], 'a plain folder inside the project folder');
    assert.deepEqual(await projects.envFilesFor(project.id, null), [env(R)], 'no cwd is the project folder');
    assert.deepEqual(await projects.envFilesFor(project.id, a), [env(R), env(a)], 'a folder: the project, then the folder');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(a, 'src', 'deep')), [env(R), env(a)], 'inside a folder');
    assert.deepEqual(await projects.envFilesFor(project.id, b), [env(R), env(b)]);
    assert.deepEqual(await projects.envFilesFor(project.id, c), [env(R)], 'a folder without a file: only the project');

    fs.rmSync(env(R));
    assert.deepEqual(await projects.envFilesFor(project.id, a), [env(a)], 'only the files that exist');
    assert.deepEqual(await projects.envFilesFor(project.id, R), []);
    assert.deepEqual(await projects.envFilesFor('nope', R), []);
  } finally { rm(a); rm(b); rm(c); t.cleanup(); }
});

test('envFilesFor: a worktree under repos/ is a folder of its own; one made outside the repository uses the repository\'s file', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const source = makeRepo('axiboard-repo-src-');
  const outside = path.join(tmpDir('axiboard-wt-'), 'feature');
  try {
    const { project } = await projects.createProject({ name: 'Trees', folders: [{ path: repo }] });
    const { project: withWorktree } = await projects.createProject({ name: 'Checked out', folders: [{ path: source, mode: 'worktree' }] });
    const env = (dir) => path.join(dir, 'local.sh');
    fs.writeFileSync(env(repo), '#!/bin/bash\n');
    gitIn(repo, 'worktree', 'add', '-q', '-b', 'feature', outside);
    assert.deepEqual(await projects.envFilesFor(project.id, outside), [env(project.root), env(repo)], 'a worktree next to the repository');
    assert.deepEqual(await projects.envFilesFor(project.id, path.join(os.tmpdir(), 'axiboard-nowhere')), [env(project.root)], 'somewhere else: only the project');

    const wt = withWorktree.folders[0].path;
    assert.ok(wt.startsWith(path.join(withWorktree.root, 'repos')), 'checked out inside the project folder');
    fs.writeFileSync(env(wt), '#!/bin/bash\n');
    assert.deepEqual(await projects.envFilesFor(withWorktree.id, wt), [env(withWorktree.root), env(wt)]);
    assert.deepEqual(await projects.envFilesFor(withWorktree.id, withWorktree.root), [env(withWorktree.root)]);
  } finally { rm(path.dirname(outside)); rm(repo); rm(source); t.cleanup(); }
});

test('the Env tab\'s list, making a file with + and keeping it out of Git in this clone', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const plain = tmpDir('axiboard-plain-');
  try {
    const { project } = await projects.createProject({ name: 'Env tab', folders: [{ path: repo }, { path: plain }] });
    let state = await projects.envFilesState(project.id);
    assert.equal(state.fileName, 'local.sh');
    assert.deepEqual(state.entries.map(e => [e.path, e.kind, e.exists, e.gitIgnored]), [
      [project.root, 'project', true, null],
      [repo, 'folder', false, false],
      [plain, 'folder', false, null],
    ]);

    const made = projects.createEnvFile(project.id, repo);
    assert.equal(made.ok, true);
    assert.equal(fs.readFileSync(made.filePath, 'utf8'), '#!/bin/bash\n\n\n');
    assert.match(projects.createEnvFile(project.id, repo).error, /already exists/);
    assert.match(projects.createEnvFile(project.id, os.tmpdir()).error, /Not the project folder/);
    assert.match(projects.createEnvFile('nope', repo).error, /Project not found/);

    const excluded = await projects.excludeEnvFile(project.id, repo);
    assert.equal(excluded.pattern, '/local.sh');
    await projects.excludeEnvFile(project.id, repo);
    const exclude = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');
    assert.equal(exclude.split('\n').filter(line => line === '/local.sh').length, 1, 'never twice');
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'nothing to commit');
    state = await projects.envFilesState(project.id);
    assert.deepEqual(state.entries[1].exists, true);
    assert.deepEqual(state.entries[1].gitIgnored, true);
    assert.match((await projects.excludeEnvFile(project.id, '/elsewhere')).error, /Not the project folder/);
  } finally { rm(repo); rm(plain); t.cleanup(); }
});

test('a local.env.sh (the old name) becomes local.sh, still out of Git, and an older phone still reads it', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Old env', folders: [{ path: repo }] });
    fs.rmSync(path.join(project.root, 'local.sh'));
    fs.writeFileSync(path.join(project.root, 'local.env.sh'), 'export A=project\n');
    fs.writeFileSync(path.join(repo, 'local.env.sh'), 'export A=repo\n');
    fs.appendFileSync(path.join(repo, '.git', 'info', 'exclude'), '/local.env.sh\n');

    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(project.root, 'local.sh'), 'utf8'), 'export A=project\n');
    assert.equal(fs.readFileSync(path.join(repo, 'local.sh'), 'utf8'), 'export A=repo\n');
    assert.ok(!fs.existsSync(path.join(project.root, 'local.env.sh')) && !fs.existsSync(path.join(repo, 'local.env.sh')));
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'still out of Git');
    assert.equal(projects.phoneEnvFilePath(repo, 'local.env.sh'), 'local.sh');
    assert.equal(projects.phoneEnvFilePath(repo, 'notes.md'), 'notes.md');

    fs.writeFileSync(path.join(repo, 'local.env.sh'), 'export A=again\n');
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(repo, 'local.sh'), 'utf8'), 'export A=repo\n', 'never over the new one');
    assert.equal(projects.phoneEnvFilePath(repo, 'local.env.sh'), 'local.env.sh', 'a real local.env.sh is that file');
  } finally { rm(repo); t.cleanup(); }
});

test('project instructions stay in the project root and leave worktree instructions and ignore rules untouched', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-repo-other-');
  try {
    const plain = tmpDir('axiboard-plain-');
    try {
      assert.match((await projects.createProject({ name: 'Plain', folders: [{ path: plain, mode: 'worktree' }] })).errors[0], /not inside a git repository/);
    } finally { rm(plain); }

    fs.writeFileSync(path.join(repo, 'AGENTS.md'), '# Repo rules\nBe tidy.\n');
    const userOverride = '# User override\nKeep these instructions.\n';
    fs.writeFileSync(path.join(repo, 'AGENTS.override.md'), userOverride);
    gitIn(repo, 'add', 'AGENTS.md', 'AGENTS.override.md');
    gitIn(repo, 'commit', '-q', '-m', 'agents');
    const excludeBefore = fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8');

    const created = await projects.createProject({
      name: 'Feature X',
      folders: [{ path: repo, mode: 'worktree' }, { path: other, mode: 'worktree' }],
    });
    assert.equal(created.ok, true);
    assert.deepEqual(created.errors, []);
    const project = created.project;
    assert.equal(project.folders.length, 2);
    const [wt, wt2] = project.folders;
    assert.equal(wt.mode, 'worktree');
    assert.equal(wt.branch, 'feature-x', 'shared branch defaults to the slug');
    assert.equal(wt2.branch, 'feature-x', 'same branch in every repo');
    assert.equal(wt.sourcePath, path.resolve(repo));
    assert.equal(wt.path, path.join(project.root, 'repos', path.basename(repo)));
    assert.ok(fs.existsSync(path.join(wt.path, 'README.md')), 'checkout populated');
    assert.equal(gitIn(wt.path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'feature-x');
    assert.equal(gitIn(repo, 'rev-parse', '--abbrev-ref', 'HEAD'), 'main', 'source repo untouched');

    // Only the project root gets the generated brief.
    const brief = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
    assert.ok(brief.includes(`- ${wt.path}`));
    assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), brief);
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.override.md'), 'utf8'), userOverride);
    assert.ok(!fs.existsSync(path.join(wt2.path, 'AGENTS.override.md')), 'no generated override in a worktree');
    for (const file of ['CLAUDE.md', 'AGENTS.md']) {
      assert.ok(!fs.existsSync(path.join(wt2.path, file)), 'no generated instructions in a worktree');
    }
    await projects.saveBrief(project.id, '# Updated project brief\n');
    await projects.syncAllProjectBriefs();
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.override.md'), 'utf8'), userOverride, 'saving and startup preserve overrides');
    assert.equal(fs.readFileSync(path.join(wt.path, 'AGENTS.md'), 'utf8'), '# Repo rules\nBe tidy.\n');
    assert.ok(!fs.existsSync(path.join(wt2.path, 'AGENTS.override.md')));
    assert.equal(fs.readFileSync(path.join(repo, '.git', 'info', 'exclude'), 'utf8'), excludeBefore);
    assert.equal(gitIn(wt.path, 'status', '--porcelain'), '', 'the worktree remains clean');
    assert.equal(gitIn(repo, 'status', '--porcelain'), '', 'the source checkout remains clean');

    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree' })).error, /already attached/);

    // A session in the worktree: project folder and the other worktree are added.
    const ctx = projects.launchContext(project.id, wt.path);
    assert.equal(ctx.worktree, true);
    assert.deepEqual(ctx.addDirs, [project.root, wt2.path]);
    assert.equal(projects.worktreeParentFor(wt.path), path.resolve(repo));
    assert.equal(projects.worktreeParentFor(repo), null);

    // Dirty worktree: refused without force, removed with it.
    fs.writeFileSync(path.join(wt.path, 'scratch.txt'), 'wip\n');
    const refused = await projects.detachFolder(project.id, wt.path, { removeWorktree: true });
    assert.equal(refused.dirty, true);
    assert.ok(fs.existsSync(wt.path));
    const forced = await projects.detachFolder(project.id, wt.path, { removeWorktree: true, force: true });
    assert.equal(forced.ok, true);
    assert.equal(forced.worktreeRemoved, true);
    assert.ok(!fs.existsSync(wt.path), 'checkout removed');
    assert.equal(gitIn(repo, 'rev-parse', '--verify', 'refs/heads/feature-x').length, 40, 'branch kept');

    // Marking done leaves worktrees alone; detaching without removal keeps it on disk.
    const done = projects.updateProject(project.id, { status: 'done' });
    assert.equal(done.project.status, 'done');
    assert.ok(fs.existsSync(wt2.path), 'marking done keeps the worktree');
    fs.writeFileSync(path.join(wt2.path, 'AGENTS.override.md'), userOverride);
    const kept = await projects.detachFolder(project.id, wt2.path, {});
    assert.equal(kept.worktreeRemoved, false);
    assert.ok(fs.existsSync(wt2.path), 'kept on disk');
    assert.equal(fs.readFileSync(path.join(wt2.path, 'AGENTS.override.md'), 'utf8'), userOverride, 'detaching preserves user files');
    gitIn(other, 'worktree', 'remove', '--force', wt2.path);
  } finally {
    t.cleanup();
    rm(repo);
    rm(other);
  }
});

test('per-repo branch names when the shared branch is off', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Split', sharedBranch: false });
    const attached = await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: 'my/branch' });
    assert.equal(attached.ok, true, attached.error);
    assert.equal(attached.folder.branch, 'my/branch');
    assert.equal(gitIn(attached.folder.path, 'rev-parse', '--abbrev-ref', 'HEAD'), 'my/branch');
    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: '-x' })).error, /Invalid branch name/);
    assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree', branch: 'again' })).error, /already attached/);
    await projects.detachFolder(project.id, attached.folder.path, { removeWorktree: true });
    assert.ok(!fs.existsSync(attached.folder.path));
  } finally {
    t.cleanup();
    rm(repo);
  }
});

test('saveBrief writes CLAUDE.md and AGENTS.md alike and restores the folder block', async () => {
  const t = setup();
  try {
    const repo = tmpDir('axiboard-repo-');
    try {
      const { project } = await projects.createProject({ name: 'Brief', folders: [{ path: repo }] });
      assert.equal((await projects.saveBrief('nope', 'x')).error, 'Project not found');
      assert.match((await projects.saveBrief(project.id, 42)).error, /text/);

      const saved = await projects.saveBrief(project.id, '# Brief\n\nShip the thing.');
      assert.equal(saved.ok, true);
      assert.ok(saved.content.startsWith('<!-- axiboard:managed -->'), 'managed block leads');
      assert.ok(saved.content.includes('# Brief\n\nShip the thing.\n'), 'user text kept, newline added');
      assert.ok(saved.content.includes(`- ${path.resolve(repo)}`), 'folder block put back');
      assert.equal(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), saved.content);
      assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), saved.content);
      assert.equal((saved.content.match(/<!-- axiboard:managed -->/g) || []).length, 1);
    } finally { rm(repo); }
  } finally { t.cleanup(); }
});

test('addProjectFiles copies dropped files into added-files and preserves duplicate names', async () => {
  const t = setup();
  const sources = tmpDir('axiboard-added-files-');
  try {
    const { project } = await projects.createProject({ name: 'Context' });
    const firstSource = path.join(sources, 'brief.txt');
    const secondDir = path.join(sources, 'other');
    fs.mkdirSync(secondDir);
    const secondSource = path.join(secondDir, 'brief.txt');
    fs.writeFileSync(firstSource, 'first');
    fs.writeFileSync(secondSource, 'second');

    assert.deepEqual(project.addedFiles, []);
    assert.equal(projects.listAddedFiles('missing').error, 'Project not found');
    assert.equal((await projects.addProjectFiles(project.id, [])).error, 'No files were dropped');

    const added = await projects.addProjectFiles(project.id, [firstSource, firstSource, secondSource, sources, path.join(sources, 'missing.txt'), 'relative.txt']);
    assert.equal(added.ok, true);
    assert.deepEqual(added.added, ['brief.txt', 'brief (2).txt']);
    assert.equal(added.errors.length, 3, 'a directory, missing source and relative path are reported');
    assert.equal(fs.readFileSync(path.join(project.root, 'added-files', 'brief.txt'), 'utf8'), 'first');
    assert.equal(fs.readFileSync(path.join(project.root, 'added-files', 'brief (2).txt'), 'utf8'), 'second');
    assert.deepEqual(added.files.map(file => [file.name, file.type]), [
      ['brief (2).txt', 'file'],
      ['brief.txt', 'file'],
    ]);

    const treeProject = projects.buildProjectTree(false).projects[0];
    assert.equal(treeProject.addedFilesPath, path.join(project.root, 'added-files'));
    assert.deepEqual(treeProject.addedFiles.map(file => file.name), ['brief (2).txt', 'brief.txt']);
  } finally {
    rm(sources);
    t.cleanup();
  }
});

test('addProjectFileBytes puts uploaded bytes in added-files, never over an existing file', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Uploads' });
    const dir = path.join(project.root, 'added-files');
    const before = t.notifications();

    const first = await projects.addProjectFileBytes(project.id, 'photo.png', Buffer.from([1, 2, 3]));
    assert.equal(first.ok, true);
    assert.deepEqual(first.added, ['photo.png']);
    assert.deepEqual(first.errors, []);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo.png'))], [1, 2, 3]);
    assert.equal(t.notifications(), before + 1, 'the window hears of the new file');

    // The same name again keeps the first file, as dropping a file twice does.
    const second = await projects.addProjectFileBytes(project.id, 'photo.png', Buffer.from([9]));
    assert.deepEqual(second.added, ['photo (2).png']);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo.png'))], [1, 2, 3]);
    assert.deepEqual([...fs.readFileSync(path.join(dir, 'photo (2).png'))], [9]);

    for (const name of ['../x', 'a/b', 'a\\b', '.', '..', '', '/etc/passwd', 'x\0y']) {
      const refused = await projects.addProjectFileBytes(project.id, name, Buffer.from('x'));
      assert.ok(refused.error || refused.errors?.length, JSON.stringify(name));
      assert.deepEqual(refused.added || [], [], JSON.stringify(name));
    }
    assert.ok(!fs.existsSync(path.join(project.root, 'x')));
    assert.deepEqual(fs.readdirSync(dir).sort(), ['photo (2).png', 'photo.png']);

    assert.equal((await projects.addProjectFileBytes('missing', 'a.txt', Buffer.from('x'))).error, 'Project not found');
    assert.ok((await projects.addProjectFileBytes(project.id, 'a.txt', 'not a buffer')).error);
  } finally { t.cleanup(); }
});

test('addProjectFileBytes does not follow an added-files link out of the project', async () => {
  const t = setup();
  const outside = tmpDir('axiboard-outside-');
  try {
    const { project } = await projects.createProject({ name: 'Linked' });
    fs.symlinkSync(outside, path.join(project.root, 'added-files'));
    const result = await projects.addProjectFileBytes(project.id, 'a.txt', Buffer.from('x'));
    assert.deepEqual(result.added, []);
    assert.equal(result.errors.length, 1);
    assert.deepEqual(fs.readdirSync(outside), []);
  } finally { rm(outside); t.cleanup(); }
});

test('the remote check for an upload refuses text that is not base64 and bytes over the limit', async () => {
  const { createRemoteApi, MAX_PHONE_UPLOAD_BYTES } = require(srcPaths.file('remote-api'));
  const seen = [];
  const api = createRemoteApi({ getHandler: () => null, localMethods: { 'add-project-file-bytes': (_c, ...args) => { seen.push(args); return { ok: true }; } } });
  assert.equal(MAX_PHONE_UPLOAD_BYTES, 8 * 1024 * 1024);
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', Buffer.from('hello').toString('base64')]), { result: { ok: true } });
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', '']), { result: { ok: true } });
  for (const bad of ['not base64!', 'abc\ndef', 'data:image/png;base64,AAAA', 7]) {
    assert.match((await api.call('add-project-file-bytes', ['p1', 'a.bin', bad])).error, /Wrong parameter 3/);
  }
  const limit = Math.ceil(MAX_PHONE_UPLOAD_BYTES / 3) * 4;
  assert.deepEqual(await api.call('add-project-file-bytes', ['p1', 'a.bin', 'A'.repeat(limit)]), { result: { ok: true } });
  assert.match((await api.call('add-project-file-bytes', ['p1', 'a.bin', 'A'.repeat(limit + 4)])).error, /Wrong parameter 3/);
  assert.match((await api.call('add-project-file-bytes', ['p1', 'x'.repeat(256), 'AAAA'])).error, /Wrong parameter 2/);
  assert.equal(seen.length, 3);
});

test('listRecentProjectFiles: newest added first, without the briefs, repos, hidden, dependency or too-deep folders', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Recent' });
    assert.equal(projects.listRecentProjectFiles('missing').error, 'Project not found');
    assert.deepEqual(projects.listRecentProjectFiles(project.id).files, [], 'a new project has only its briefs');
    const root = project.root;
    const write = async (rel) => {
      fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
      fs.writeFileSync(path.join(root, rel), rel);
      await new Promise(resolve => setTimeout(resolve, 15));
    };
    // Oldest to newest. Everything after five.md is newer and must still not show.
    for (const rel of ['one.md', 'notes/two.md', 'added-files/three.pdf', 'four.md', 'notes/five.md',
      'repos/app/src/index.js', '.hidden/secret.md', '.env', 'node_modules/pkg/index.js', 'deep/a/b/c/d/e/f/too-deep.md']) {
      await write(rel);
    }
    fs.symlinkSync(path.join(root, 'notes'), path.join(root, 'linked-notes'));
    fs.rmSync(path.join(root, 'CLAUDE.md'));
    await write('CLAUDE.md');
    await write('six.md');

    const recent = projects.listRecentProjectFiles(project.id);
    assert.equal(recent.ok, true);
    assert.deepEqual(recent.files.map(f => f.relativePath),
      ['six.md', path.join('notes', 'five.md'), 'four.md', path.join('added-files', 'three.pdf'), path.join('notes', 'two.md')]);
    assert.equal(recent.files[1].name, 'five.md');
    assert.ok(Date.parse(recent.files[0].added) >= Date.parse(recent.files[1].added));
    assert.equal(projects.listRecentProjectFiles(project.id, 2).files.length, 2);
    assert.ok(!projects.listRecentProjectFiles(project.id, 50).files.some(f => /^(linked-notes|repos|node_modules|\.)|too-deep|CLAUDE\.md$/.test(f.relativePath)));
  } finally { t.cleanup(); }
});

test('readProjectPlan, setPlanItem, appendPlanItem, editPlanItem and links work on the plan in the database', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Tracked' });
    let read = projects.readProjectPlan(project.id);
    assert.equal(read.ok, true);
    assert.deepEqual([read.hasPlan, read.hasTracker, read.hasTodos], [false, false, false], 'nothing up front');
    assert.equal(read.plan.total, 0);
    assert.deepEqual([read.store, read.migrationError, read.backupDir], ['db', null, null]);
    assert.equal('revision' in read || 'straggler' in read, false, 'the plan has no text');
    assert.equal(read.planPath, path.join(project.root, 'plan.md'));

    assert.match(projects.setPlanItem(project.id, 'plan', 0, true).error, /not a checkbox/);
    assert.match(projects.setPlanItem(project.id, 'notes', 0, true).error, /Unknown file/);

    // The tracker's first item, as "- [ ] text" appended to an empty tracker was: a phase of its own.
    assert.equal(projects.appendPlanItem(project.id, 'plan', 'Phase 1: Start').ok, true);
    const ops = projects.applyPlanOps(project.id, [
      { op: 'add_item', phase: projects.readProjectPlan(project.id).plan.phases[0].id, text: 'one' },
      { op: 'add_item', phase: projects.readProjectPlan(project.id).plan.phases[0].id, text: 'two' },
      { op: 'add_phase', text: 'Phase 2: Finish', ref: 'b' },
      { op: 'add_item', phase: 'b', text: 'three' },
    ]);
    assert.equal(ops.ok, true);
    assert.equal(ops.plan.plan.total, 2);
    read = projects.readProjectPlan(project.id);
    assert.equal(read.plan.next.title, 'Phase 1: Start');
    assert.equal(read.hasTracker, true);
    // Lines as the Markdown of the tracker has them: "## [ ] Phase 1: Start", "- [ ] one", "- [ ] two", "", "## Phase 2: Finish"...
    assert.deepEqual(read.plan.phases.map(p => [p.line, p.items.map(i => i.line)]), [[0, [1, 2]], [4, [5]]]);
    assert.ok(read.plan.phases.every(p => typeof p.id === 'string' && p.items.every(i => typeof i.id === 'string')));

    const ticked = projects.setPlanItem(project.id, 'plan', 1, true);
    assert.deepEqual(ticked, { ok: true, text: 'one' });
    assert.equal(projects.readProjectPlan(project.id).plan.phases[0].ticked, 1);
    assert.match(projects.setPlanItem(project.id, 'plan', 3, true).error, /not a checkbox/, 'a blank line');
    assert.deepEqual(projects.setPlanItem(project.id, 'plan', 4, true), { ok: true, text: 'Phase 2: Finish' }, "a phase's heading");
    assert.equal(projects.readProjectPlan(project.id).plan.phases[1].done, true);

    assert.match(projects.appendPlanItem(project.id, 'todos', '   ').error, /Nothing/);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Call back').ok, true);
    read = projects.readProjectPlan(project.id);
    assert.equal(read.hasTodos, true);
    assert.deepEqual(read.todos.map(x => [x.text, x.done, x.line]), [['Call back', false, 0]]);
    assert.equal(projects.appendPlanItem(project.id, 'plan', 'four').ok, true);
    // Phase 2 is done, so in the archive: the item goes into the last phase that is active.
    assert.deepEqual(projects.readProjectPlan(project.id).plan.phases.map(p => p.items.map(i => i.text)), [['one', 'two', 'four'], ['three']], 'into the last active phase');
    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `no ${name}`);

    const edited = projects.editPlanItem(project.id, 'todos', 0, '  Call the client back ');
    assert.deepEqual(edited, { ok: true, text: 'Call the client back', previous: 'Call back' });
    assert.match(projects.editPlanItem(project.id, 'todos', 0, '   ').error, /Nothing/);
    assert.match(projects.editPlanItem(project.id, 'todos', 5, 'x').error, /not a checkbox/);
    assert.match(projects.editPlanItem(project.id, 'notes', 0, 'x').error, /Unknown file/);

    assert.equal(projects.recordPlanLink(project.id, 'plan', 'Phase 1: Start', 'sess-1', 'started'), true);
    assert.equal(projects.recordPlanLink(project.id, 'plan', '', 'sess-1', 'started'), false);
    read = projects.readProjectPlan(project.id);
    assert.deepEqual(read.links.map(l => [l.file, l.itemText, l.sessionId, l.kind]), [['plan', 'Phase 1: Start', 'sess-1', 'started']]);
    assert.equal(projects.readProjectPlan('nope').error, 'Project not found');
  } finally { t.cleanup(); }
});

test('readProjectPlan without the archive has the active phases and todos, with the counts and the lines of the whole plan', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Archive' });
    const { ids } = projects.applyPlanOps(project.id, [
      { op: 'add_phase', text: 'Old', done: true, ref: 'old' }, { op: 'add_phase', text: 'Now', ref: 'now' }, { op: 'add_item', phase: 'now', text: 'go' },
      { op: 'add_todo', text: 'made', done: true }, { op: 'add_todo', text: 'to make' },
    ]);
    const all = projects.readProjectPlan(project.id);
    assert.deepEqual(all.plan.phases.map(p => [p.title, !!p.archivedAt]), [['Old', true], ['Now', false]], 'a phone gets all of it');
    assert.deepEqual(all.todos.map(x => [x.text, !!x.archivedAt]), [['made', true], ['to make', false]]);
    const active = projects.readProjectPlan(project.id, { archive: false });
    assert.deepEqual(active.plan.phases, [all.plan.phases[1]], 'the same line as in the whole tracker');
    assert.deepEqual(active.todos, [all.todos[1]]);
    assert.deepEqual(active.archive, { phases: 1, phasesDone: 1, todos: 1, todosDone: 1 });
    assert.deepEqual([active.plan.done, active.plan.total, active.hasPlan], [1, 2, true]);
    // With everything archived there is still a plan.
    projects.applyPlanOps(project.id, [{ op: 'archive', id: ids.now }]);
    const none = projects.readProjectPlan(project.id, { archive: false });
    assert.deepEqual([none.plan.phases, none.plan.next, none.hasPlan, none.plan.total], [[], null, true, 2]);
  } finally { t.cleanup(); }
});

test('the plan has no text: its tools and channels for one are gone, and hasPlan says it has phases', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Texted' });
    for (const name of ['getPlanText', 'savePlanText', 'resolvePlanStraggler']) assert.equal(projects[name], undefined, name);
    assert.equal(projects.readProjectPlan(project.id).hasPlan, false);
    projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Phase 1' }]);
    assert.equal(projects.readProjectPlan(project.id).hasPlan, true);
    const tools = projects.planTools();
    assert.deepEqual(Object.keys(tools).sort(), ['applyOps', 'read']);
    assert.deepEqual(Object.keys(tools.read(project.id)).sort(), ['ok', 'phases', 'todos']);
  } finally { t.cleanup(); }
});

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
  const lineChange = (channel) => (_client, id, kind, line, value, expected) =>
    projects.changePlanLine(id, kind, line, expected, channel === 'set-plan-item' ? { done: !!value } : { text: value });
  const files = withPlanFiles({
    'read-project-file': (_client, projectPath, relativePath) => phoneFiles.read(projectPath, relativePath),
    'read-project-file-chunk': (_client, projectPath, relativePath, offset) => phoneFiles.chunk(projectPath, relativePath, offset),
    'save-project-file': (_client, projectPath, relativePath, content, expectedVersion) => phoneFiles.save(projectPath, relativePath, content, expectedVersion),
    'locate-file': (_client, filePath, cwd) => phoneFiles.locate(filePath, cwd),
  }, { projects, roots });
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
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_item', phase, text: 'one' }, { op: 'add_item', phase, text: 'two' }]).ok, true);
    assert.deepEqual(await call('append-plan-item', [project.id, 'todos', 'Call back']), { ok: true });

    let plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(plan.plan.phases.map(p => [p.title, p.line, p.items.map(i => [i.text, i.line, i.done])]), [['Phase 1: Start', 0, [['one', 1, false], ['two', 2, false]]]]);
    assert.deepEqual(plan.todos.map(x => [x.text, x.line]), [['Call back', 0]]);
    assert.equal(plan.trackerPath, path.join(project.root, 'plan-tracker.md'));

    // A tick and an edit with the text the phone saw on the line.
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 2, true, 'two']), { ok: true, text: 'two' });
    assert.deepEqual(await call('edit-plan-item', [project.id, 'todos', 0, 'Call the client back', 'Call back']), { ok: true, text: 'Call the client back', previous: 'Call back' });
    plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(plan.plan.phases[0].items.map(i => [i.text, i.done]), [['one', false], ['two', true]]);
    assert.equal(plan.todos[0].text, 'Call the client back');

    // A session adds an item at the top meanwhile: the line the phone saw now holds another text, and nothing changes.
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_item', phase, text: 'zero', after: null }]).ok, true);
    assert.match((await call('set-plan-item', [project.id, 'plan', 1, true, 'one'])).error, /The plan changed meanwhile/);
    assert.match((await call('edit-plan-item', [project.id, 'plan', 1, 'uno', 'one'])).error, /The plan changed meanwhile/);
    plan = await call('get-project-plan', [project.id]);
    assert.deepEqual(plan.plan.phases[0].items.map(i => [i.text, i.done]), [['zero', false], ['one', false], ['two', true]]);
    // Pulled again, the phone ticks the line where the item is now.
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 2, true, 'one']), { ok: true, text: 'one' });
    assert.deepEqual(await call('set-plan-item', [project.id, 'plan', 0, true, 'Phase 1: Start']), { ok: true, text: 'Phase 1: Start' }, "a phase's heading");
    assert.match((await call('edit-plan-item', [project.id, 'todos', 0, ' ', 'Call the client back'])).error, /Nothing to save/);
    await assert.rejects(call('edit-plan-item', [project.id, 'todos', 0, 'two\nlines', 'Call the client back']), /Wrong parameter 4/);

    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `no ${name}`);
  } finally { t.cleanup(); }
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
  } finally { t.cleanup(); }
});

test("a phone opens the plan's files by their paths: the tracker and the todos read from the database, plan.md empty, none saved", async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Opened' });
    const call = phoneApi(() => [project.root]);
    const phase = 'p';
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Phase 1: Start', ref: phase }, { op: 'add_item', phase, text: 'one', done: true }, { op: 'add_todo', text: 'Call back' }]).ok, true);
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
    assert.match(tracker.content, /^- \[x\] one$/m);
    assert.match((await call('read-project-file', [project.root, 'todos.md'])).content, /^- \[ \] Call back$/m);
    const refused = await call('save-project-file', [project.root, 'todos.md', '- [ ] other\n']);
    assert.equal(refused.ok, false);
    assert.match(refused.error, /cannot be saved as text/);

    const chunk = await call('read-project-file-chunk', [project.root, 'plan-tracker.md', 0]);
    assert.match(Buffer.from(chunk.base64, 'base64').toString('utf8'), /^- \[x\] one$/m);
    assert.equal((await call('read-project-file-chunk', [project.root, 'plan-tracker.md', 9999])).ok, false);

    assert.deepEqual(await call('locate-file', [path.join(project.root, 'plan-tracker.md')]), { ok: true, root: project.root, relativePath: 'plan-tracker.md', type: 'file' });
    assert.deepEqual(await call('locate-file', ['plan.md', project.root]), { ok: true, root: project.root, relativePath: 'plan.md', type: 'file' });

    // Any other file is the phone's file, as before; a folder the phone may not reach is refused.
    fs.writeFileSync(path.join(project.root, 'notes.md'), 'hello\n');
    assert.equal((await call('read-project-file', [project.root, 'notes.md'])).content, 'hello\n');
    const outside = phoneApi(() => []);
    assert.deepEqual(await outside('read-project-file', [project.root, 'plan.md']), { ok: false, error: 'Not a folder of a project' });
  } finally { t.cleanup(); }
});

test("a project whose plan is still in its files: a phone reads plan.md from the folder", async () => {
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
  } finally { t.cleanup(); }
});

test('a phone that knows the plan in the database: apply-plan-ops, advertised in the hello; no plan text to get or save', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'New phone' });
    const call = phoneApi(() => [project.root]);
    for (const method of ['get-plan-text', 'save-plan-text', 'resolve-plan-straggler']) await assert.rejects(call(method, [project.id]), /Not available remotely/);

    const added = await call('apply-plan-ops', [project.id, [
      { op: 'add_phase', text: 'Phase 1', ref: 'a' },
      { op: 'add_item', phase: 'a', text: 'one', ref: 'b' },
      { op: 'add_todo', text: 'later' },
    ]]);
    assert.equal(added.ok, true);
    assert.equal(added.plan.plan.phases[0].items[0].id, added.ids.b);
    const done = await call('apply-plan-ops', [project.id, [{ op: 'set_done', id: added.ids.b, done: true }, { op: 'delete', id: added.plan.todos[0].id }]]);
    assert.deepEqual([done.plan.plan.phases[0].ticked, done.plan.todos.length], [1, 0]);
    // All or none: an unknown id stops the list, and the tick before it is not made.
    assert.match((await call('apply-plan-ops', [project.id, [{ op: 'set_done', id: added.ids.b, done: false }, { op: 'delete', id: 'nope' }]])).error, /./);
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
  } finally { t.cleanup(); }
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
    assert.match(projects.setPlanItem(project.id, 'plan', 3, true).error, /still in its files/);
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
    assert.deepEqual(read.plan.phases.map(p => [p.title, p.items.map(i => [i.text, i.done])]), [['Phase 1: Build', [['Tables', true], ['Store', false]]]]);
    assert.deepEqual(read.todos.map(x => x.text), ['Icon']);
    assert.match(fs.readFileSync(path.join(project.root, 'note.md'), 'utf8'), /## plan\.md, moved here from the project folder \(\d{4}-\d\d-\d\d\)\n\n# Older plan\n\nShip it\.\n$/);
    const backup = path.join(project.root, '.axiboard-backup', fs.readdirSync(path.join(project.root, '.axiboard-backup'))[0]);
    assert.equal(read.backupDir, backup);
    assert.deepEqual(fs.readdirSync(backup).sort(), ['README.md', 'plan-tracker.md', 'plan.md', 'todos.md']);
    for (const name of ['plan.md', 'plan-tracker.md', 'todos.md']) assert.equal(fs.existsSync(path.join(project.root, name)), false, `${name} moved`);
    assert.deepEqual(projects.setPlanItem(project.id, 'plan', 2, true), { ok: true, text: 'Store' });

    // Back to the 1.4 files, on request.
    const exported = projects.exportPlanFiles(project.id);
    assert.equal(exported.ok, true);
    assert.equal(fs.readFileSync(path.join(exported.dir, 'plan-tracker.md'), 'utf8'), '# Older plan tracker\n\n## Phase 1: Build\n- [x] Tables\n- [x] Store\n');
    assert.equal(projects.planBackupFolder(project.id).dir, path.join(project.root, '.axiboard-backup'));

    // A deleted project leaves its plan in its folder.
    projects.deleteProject(project.id);
    assert.ok(fs.readdirSync(path.join(project.root, '.axiboard-backup')).some(name => name.startsWith('removed-project-')));
  } finally { t.cleanup(); }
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
    assert.deepEqual(read.plan.phases.map(p => [p.title, p.items.map(i => [i.text, i.done])]), [['Phase 1: Later', [['One', true], ['Two', false]]]]);
    assert.equal(fs.existsSync(path.join(project.root, 'plan-tracker.md')), false, 'moved');
    assert.equal(fs.existsSync(path.join(read.backupDir, 'plan-tracker.md')), true, 'backed up');
    // A change works right away too: it is the database's.
    assert.equal(projects.applyPlanOps(project.id, [{ op: 'add_todo', text: 'after the move' }]).ok, true);
  } finally { t.cleanup(); }
});

test('the plan watcher reads a plan file a session with the old rules writes, and credits its ticks to the running project session', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Watched' });
    projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Phase 1: A', ref: 'a' }, { op: 'add_item', phase: 'a', text: 'one' }]);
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
      // macOS starts a folder watch a moment after fs.watch returns: write until the watcher has read it.
      await waitUntil(() => {
        if (!fs.existsSync(tracker) && projects.readProjectPlan(project.id).plan.phases[0].items[0].done) return true;
        fs.writeFileSync(tracker, '## Phase 1: A\n- [x] one\n- [ ] two\n');
        return false;
      }, { interval: 500 });
      const read = projects.readProjectPlan(project.id);
      assert.deepEqual(read.plan.phases[0].items.map(i => [i.text, i.done]), [['one', true], ['two', false]]);
      assert.deepEqual(read.links.map(l => [l.itemText, l.sessionId, l.kind]), [['one', 's-new', 'ticked']], 'newest running session of the project');
      assert.ok(sent.some(([channel, id]) => channel === 'project-plan-changed' && id === project.id));
      assert.deepEqual(sent.filter(([channel]) => channel === 'project-plan-straggler'), [['project-plan-straggler', project.id, { file: 'plan-tracker.md', sessionId: 's-new' }]]);
      assert.ok(fs.readdirSync(path.join(project.root, '.axiboard-backup', 'stragglers')).some(name => name.endsWith('-plan-tracker.md')));

      // A tick made through setPlanItem is the page's, not a session's.
      const before = read.links.length;
      projects.setPlanItem(project.id, 'plan', 2, true);
      assert.equal(projects.readProjectPlan(project.id).links.length, before);
    } finally {
      projects.stopPlanWatchers();
    }
  } finally { t.cleanup(); }
});

test('a project says whether its note has text, and the watcher tells the page', async () => {
  const t = setup();
  try {
    const sent = [];
    projects.initPlanWatch({ activeSessions: new Map(), send: (...args) => sent.push(args) });
    try {
      const { project } = await projects.createProject({ name: 'Dotted' });
      assert.equal(project.hasNote, false, 'a new project has no note');
      const note = path.join(project.root, 'note.md');
      const listed = () => projects.buildProjectTree(false).projects.find(p => p.id === project.id).hasNote;

      for (const [text, expected] of [['', false], [' \n\n', false], ['# Dotted note\n\n', false], ['Call the printer.\n', true], ['# Dotted note\n\nCall the printer.\n', true]]) {
        fs.writeFileSync(note, text);
        assert.equal(listed(), expected, JSON.stringify(text));
      }

      const lastIs = expected => () => isDeepStrictEqual(sent.at(-1), expected);
      // macOS starts a folder watch a moment after fs.watch returns, and the writes above come
      // right after createProject started it: they may go unseen. Write the same text again until
      // the watcher has told the page once; from then on it is known to see the folder.
      const lastText = fs.readFileSync(note, 'utf8');
      await waitUntil(() => {
        if (lastIs(['project-note-changed', project.id, true])()) return true;
        fs.writeFileSync(note, lastText);
        return false;
      }, { interval: 500 });
      assert.deepEqual(sent.at(-1), ['project-note-changed', project.id, true]);
      fs.rmSync(note);
      await waitUntil(lastIs(['project-note-changed', project.id, false]));
      assert.deepEqual(sent.at(-1), ['project-note-changed', project.id, false]);
      assert.equal(sent.some(([channel]) => channel === 'project-plan-changed'), false, 'the note redraws nothing else');
      assert.match(fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8'), /note\.md is the user's own notes pad\. Do not write in it/);
    } finally {
      projects.stopPlanWatchers();
    }
  } finally { t.cleanup(); }
});

test('adoptPlan turns a plan-mode plan into phases with their items, added after the plan\'s own', async () => {
  const t = setup();
  const plans = tmpDir('axiboard-plans-');
  try {
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [], notifyRendererProjectsChanged() {}, plansDir: plans });
    fs.writeFileSync(path.join(plans, 'big-idea.md'), [
      '# Big idea', '', 'Why we do it.', '', '- a loose step', '',
      '## Context', 'Some text, no list.', '',
      '## Step 1: Build', '1. Tables', '2. Store', '   - [x] a sub-step done', '',
      '```sh', '- not a step', '```', '',
      '### [x] Step 2: Ship', '* Release', '',
    ].join('\n'));
    const { project } = await projects.createProject({ name: 'Adopter' });
    projects.applyPlanOps(project.id, [{ op: 'add_phase', text: 'Own phase' }]);
    assert.match(projects.adoptPlan(project.id, 'missing.md').error, /no longer exists/);
    assert.deepEqual(projects.adoptPlan(project.id, '../big-idea.md'), { ok: true, phases: 3 }, 'basename only');
    assert.deepEqual(projects.readProjectPlan(project.id).plan.phases.map(p => [p.title, p.headingDone, p.items.map(i => [i.text, i.done])]), [
      ['Own phase', null, []],
      ['Big idea', null, [['a loose step', false]]],
      ['Step 1: Build', null, [['Tables', false], ['Store', false], ['a sub-step done', true]]],
      ['Step 2: Ship', true, [['Release', false]]],
    ]);
    assert.equal(fs.existsSync(path.join(project.root, 'plan.md')), false, 'no file');
    fs.writeFileSync(path.join(plans, 'prose.md'), '# Prose\n\nOnly words.\n');
    assert.match(projects.adoptPlan(project.id, 'prose.md').error, /no steps/);
  } finally {
    rm(plans);
    t.cleanup();
  }
});

test('templates: listed from the bundled folder, applied with tokens, tracks created, rules appended', async () => {
  const t = setup();
  const bundled = path.join(__dirname, '..', 'templates');
  try {
    projects.init({
      db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => [],
      notifyRendererProjectsChanged() {}, templatesDir: bundled, isHarnessId: (id) => id === 'claude' || id === 'codex',
    });
    const listed = projects.listTemplates();
    assert.equal(listed.dir, bundled);
    assert.deepEqual(listed.templates.map(x => x.kind), ['customer', 'feature', 'research']);
    assert.deepEqual(listed.templates.find(x => x.kind === 'feature').tracks.map(x => x.name), ['Plan', 'Build', 'Review']);

    assert.match((await projects.createProject({ name: 'x', template: 'nope' })).error, /Unknown template/);
    assert.match((await projects.createProject({ name: 'x', template: '../etc' })).error, /Unknown template/);

    const { project } = await projects.createProject({ name: 'Onboarding flow', template: 'customer' });
    assert.deepEqual(project.tracks.map(x => x.name), ['Discovery', 'Proposal', 'Build']);
    assert.deepEqual(project.tracks.map(x => x.cwd), [null, null, null], 'template tracks start in the project folder');
    const brief = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
    assert.ok(brief.startsWith('<!-- axiboard:managed -->'), 'the managed block leads');
    assert.ok(brief.includes('\n# Onboarding flow\n'), 'title from the project name');
    assert.ok(brief.includes('## How this project works'), 'template text kept');
    assert.ok(brief.includes(`Project folder: ${project.root}`), 'root token filled in');
    assert.ok(!brief.includes('{{'), 'no tokens left');
    assert.ok(brief.includes('## Working rules'), 'rules still appended');
    assert.ok(brief.includes('## Attached folders'), 'folder list still there');
    assert.equal(fs.readFileSync(path.join(project.root, 'AGENTS.md'), 'utf8'), brief);
    assert.ok(fs.readFileSync(path.join(project.root, 'contacts.md'), 'utf8').startsWith('# Contacts for Onboarding flow'));
    assert.ok(fs.existsSync(path.join(project.root, 'proposals', 'README.md')));
    assert.ok(!fs.existsSync(path.join(project.root, 'template.json')), 'metadata not copied');
    assert.ok(!fs.existsSync(path.join(project.root, 'plan.md')), 'still no plan until a session writes one');
  } finally { t.cleanup(); }
});

test('templates are seeded once into a missing folder and never overwritten', () => {
  const dir = path.join(tmpDir('axiboard-tpl-'), 'templates');
  try {
    projects.init({ db: makeFakeDb(), log: { info() {}, error() {} }, buildProjectsFromCache: () => [], templatesDir: dir });
    const first = projects.listTemplates();
    assert.equal(first.templates.length, 3, 'seeded from the bundle');
    fs.writeFileSync(path.join(dir, 'feature', 'CLAUDE.md'), '# {{name}}\n\nMine now.\n');
    fs.mkdirSync(path.join(dir, 'mine'));
    fs.writeFileSync(path.join(dir, 'mine', 'template.json'), JSON.stringify({ name: 'Mine', tracks: [{ name: 'Only', cli: 'codex' }] }));
    fs.mkdirSync(path.join(dir, 'broken'));
    fs.writeFileSync(path.join(dir, 'broken', 'template.json'), '{ not json');
    const second = projects.listTemplates();
    assert.deepEqual(second.templates.map(x => x.name), ['Customer', 'Feature', 'Mine', 'Research'], 'user template listed, broken one skipped');
    assert.ok(fs.readFileSync(path.join(dir, 'feature', 'CLAUDE.md'), 'utf8').includes('Mine now.'), 'edit kept');
    assert.deepEqual(second.templates.find(x => x.kind === 'mine').tracks, [{ name: 'Only', cli: 'codex' }]);
  } finally {
    rm(path.dirname(dir));
  }
});

test('projectsRoot expands ~ and falls back to ~/Axiboard', () => {
  const home = os.homedir();
  projects.init({ db: { getSetting: () => ({ projectsRoot: '~/Work/projects' }) }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Work', 'projects'));
  projects.init({ db: { getSetting: () => ({}) }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Axiboard'));
  projects.init({ db: { getSetting: () => null }, buildProjectsFromCache: () => [] });
  assert.equal(projects.projectsRoot(), path.join(home, 'Axiboard'));
});

test('folderGitStatus reads the live branch of an in-place repo and skips plain folders', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const plain = tmpDir('axiboard-plain-');
  try {
    const created = await projects.createProject({
      name: 'Live branch',
      folders: [{ path: repo, mode: 'in-place' }, { path: plain, mode: 'in-place' }],
    });
    assert.equal(created.ok, true);

    const first = await projects.folderGitStatus(created.project.id);
    assert.equal(first.ok, true);
    assert.equal(first.byPath[repo].git, true);
    assert.equal(first.byPath[repo].branch, 'main');
    assert.equal(first.byPath[repo].dirty, false);
    assert.deepEqual(first.byPath[plain], { git: false });

    // The cache hides a change until it is forced or expires.
    gitIn(repo, 'checkout', '-q', '-b', 'topic');
    fs.writeFileSync(path.join(repo, 'notes.txt'), 'wip\n');
    assert.equal((await projects.folderGitStatus(created.project.id)).byPath[repo].branch, 'main');
    const forced = await projects.folderGitStatus(created.project.id, { force: true });
    assert.equal(forced.byPath[repo].branch, 'topic');
    assert.equal(forced.byPath[repo].dirty, true);

    await assert.rejects(projects.folderGitStatus('missing'), /not found/);
  } finally {
    rm(plain);
    rm(repo);
    t.cleanup();
  }
});

test('projectGitInfo and projectGitDiff expose read-only data for attached repositories only', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-other-repo-');
  try {
    const created = await projects.createProject({
      name: 'Git details',
      folders: [{ path: repo, mode: 'in-place' }],
    });
    fs.writeFileSync(path.join(repo, 'README.md'), '# changed\n');

    const info = await projects.projectGitInfo(created.project.id);
    assert.equal(info.ok, true);
    assert.equal(info.repositories.length, 1);
    assert.equal(info.repositories[0].path, repo);
    assert.equal(info.repositories[0].changes[0].path, 'README.md');

    const diff = await projects.projectGitDiff(created.project.id, repo, 'README.md');
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /[+]# changed/);

    await assert.rejects(projects.projectGitDiff(created.project.id, other, 'README.md'), /not attached/);
  } finally {
    rm(other);
    rm(repo);
    t.cleanup();
  }
});

test('the project folder is a Git repository only with a .git of its own, and then comes first as "project"', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  try {
    const { project } = await projects.createProject({ name: 'Own repo', folders: [{ path: repo, mode: 'in-place' }] });
    // Not a repository yet: only the attached folder, and the project folder is refused.
    assert.equal(projects.projectFolderGit(project.id).git, false);
    let info = await projects.projectGitInfo(project.id);
    assert.deepEqual(info.repositories.map(r => r.path), [repo]);
    assert.deepEqual(info.projectFolder, { path: project.root, git: false }, 'the History offers git init from this');
    assert.throws(() => projects.requireGitFolder(project.id, project.root), /not attached/);
    assert.equal(fs.existsSync(path.join(project.root, '.gitignore')), false, 'nothing is written while it is not a repository');

    const init = await projects.initProjectGit(project.id);
    assert.equal(init.ok, true);
    assert.equal(projects.projectFolderGit(project.id).git, true);
    assert.match((await projects.initProjectGit(project.id)).error, /already a Git repository/);

    info = await projects.projectGitInfo(project.id);
    assert.deepEqual(info.repositories.map(r => r.path), [project.root, repo], 'the project folder first, then the attached ones');
    assert.deepEqual(info.projectFolder, { path: project.root, git: true });
    assert.equal(info.repositories[0].project, true);
    assert.equal(info.repositories[0].label, 'project');
    assert.equal(info.repositories[0].git, true);
    assert.equal(info.repositories[1].project, undefined);
    assert.equal(info.repositories[1].label, undefined);

    // Every Git call of the tab takes it: a diff of one of its files.
    assert.equal(projects.requireGitFolder(project.id, project.root).project, true);
    assert.throws(() => projects.requireAttachedFolder(project.id, project.root), /not attached/, 'the Knowledge tab boundary is unchanged');
    gitIn(project.root, 'config', 'user.email', 'test@example.com');
    gitIn(project.root, 'config', 'user.name', 'Test');
    gitIn(project.root, 'add', 'CLAUDE.md');
    gitIn(project.root, 'commit', '-q', '-m', 'brief');
    fs.appendFileSync(path.join(project.root, 'CLAUDE.md'), '\nchanged\n');
    const diff = await projects.projectGitDiff(project.id, project.root, 'CLAUDE.md');
    assert.equal(diff.ok, true);
    assert.match(diff.diff, /[+]changed/);
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('initProjectGit keeps a .gitignore block for local.sh, repos/ and the attached folders inside the project folder', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Ignored' });
    fs.writeFileSync(path.join(project.root, '.gitignore'), 'node_modules/\n!local.sh\n');
    assert.equal((await projects.initProjectGit(project.id)).ok, true);
    const first = fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8');
    const lines = first.split('\n');
    assert.match(lines[0], /^# axiboard:managed start/);
    assert.ok(lines.includes('/local.sh'));
    assert.ok(lines.includes('/local.env.sh'));
    assert.ok(lines.includes('/repos/'));
    assert.ok(lines.includes('# axiboard:managed end'));
    assert.ok(first.endsWith('\nnode_modules/\n!local.sh\n'), "the user's rules stay, after the block, so they can take a file back");
    assert.equal(gitIn(project.root, 'check-ignore', 'local.sh', 'repos/x/file').split('\n').length, 1, 'repos/ is ignored, local.sh taken back by the user');

    // Read again: unchanged. A folder attached inside the project folder joins the block.
    await projects.projectGitInfo(project.id);
    assert.equal(fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8'), first);
    const inner = path.join(project.root, 'code', 'app');
    fs.mkdirSync(inner, { recursive: true });
    gitIn(inner, 'init', '-q');
    t.db.upsertProjectFolder({ projectId: project.id, path: inner, mode: 'in-place', sortOrder: 1 });
    await projects.projectGitInfo(project.id);
    const second = fs.readFileSync(path.join(project.root, '.gitignore'), 'utf8');
    assert.ok(second.split('\n').includes('/code/app/'));
    assert.equal(second.split('# axiboard:managed start').length, 2, 'one block');
    assert.ok(second.endsWith('\nnode_modules/\n!local.sh\n'));
  } finally {
    t.cleanup();
  }
});

test('a project folder inside another repository is not one of the Git tab\'s repositories', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    gitIn(t.root, 'init', '-q');
    const { project } = await projects.createProject({ name: 'Inside' });
    assert.equal(projects.projectFolderGit(project.id).git, false);
    assert.deepEqual((await projects.projectGitInfo(project.id)).repositories, []);
    assert.throws(() => projects.requireGitFolder(project.id, project.root), /not attached/);
    await assert.rejects(projects.projectGitDiff(project.id, project.root, 'CLAUDE.md'), /not attached/);
    // Put under Git of its own, it is one.
    assert.equal((await projects.initProjectGit(project.id)).ok, true);
    assert.deepEqual((await projects.projectGitInfo(project.id)).repositories.map(r => r.path), [project.root]);
  } finally {
    t.cleanup();
  }
});

test('a project folder also attached is listed once, as the attached folder', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Both' });
    gitIn(project.root, 'init', '-q');
    t.db.upsertProjectFolder({ projectId: project.id, path: project.root, mode: 'in-place', sortOrder: 0 });
    const info = await projects.projectGitInfo(project.id);
    assert.deepEqual(info.repositories.map(r => [r.path, r.label]), [[project.root, 'project']]);
  } finally {
    t.cleanup();
  }
});

test('editPlanItem rewrites a todo and keeps its tick and its place', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Edited' });
    assert.match(projects.editPlanItem(project.id, 'todos', 0, 'x').error, /not a checkbox/);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Call back').ok, true);
    assert.equal(projects.appendPlanItem(project.id, 'todos', 'Send invoice').ok, true);
    let read = projects.readProjectPlan(project.id);
    const first = read.todos[0];
    assert.equal(projects.setPlanItem(project.id, 'todos', first.line, true).ok, true);

    const edited = projects.editPlanItem(project.id, 'todos', first.line, '  Call the client back ');
    assert.equal(edited.ok, true);
    assert.equal(edited.text, 'Call the client back');
    assert.equal(edited.previous, 'Call back');
    read = projects.readProjectPlan(project.id);
    assert.deepEqual(read.todos.map(x => [x.text, x.done]), [['Call the client back', true], ['Send invoice', false]], 'text changes, tick and order stay');

    assert.match(projects.editPlanItem(project.id, 'todos', first.line, '   ').error, /Nothing/);
    assert.match(projects.editPlanItem(project.id, 'notes', 0, 'x').error, /Unknown file/);
  } finally {
    t.cleanup();
  }
});

test('listEnvFiles finds .env and .env.*, sorted, samples excluded from the default pick', () => {
  const dir = tmpDir('axiboard-env-');
  try {
    assert.deepEqual(projects.listEnvFiles(dir), [], 'a folder with no .env has none');
    fs.writeFileSync(path.join(dir, '.env'), 'A=1\n');
    fs.writeFileSync(path.join(dir, '.env.local'), 'B=2\n');
    fs.writeFileSync(path.join(dir, '.env.example'), 'A=\n');
    fs.writeFileSync(path.join(dir, 'env'), 'not one\n');
    fs.writeFileSync(path.join(dir, '.environment'), 'not one either\n');
    fs.mkdirSync(path.join(dir, '.env.d'));

    assert.deepEqual(projects.listEnvFiles(dir), ['.env', '.env.example', '.env.local'],
      'files only, sorted, nothing that merely starts with .env');
    assert.deepEqual(projects.defaultEnvSelection(dir), ['.env', '.env.local'],
      'a sample is listed but not ticked');
    assert.deepEqual(projects.listEnvFiles(path.join(dir, 'nope')), [], 'a missing folder has none');
  } finally { rm(dir); }
});

test('copyEnvFiles copies only the named files, never overwrites, ignores names the source lacks', () => {
  const source = tmpDir('axiboard-env-src-');
  const target = tmpDir('axiboard-env-dst-');
  try {
    fs.writeFileSync(path.join(source, '.env'), 'A=1\n');
    fs.writeFileSync(path.join(source, '.env.local'), 'B=2\n');
    fs.writeFileSync(path.join(source, '.env.test'), 'C=3\n');
    fs.writeFileSync(path.join(target, '.env.local'), 'KEEP=me\n');

    const result = projects.copyEnvFiles(source, target, ['.env', '.env.local', '../../secrets', '.env.missing']);
    assert.deepEqual(result.copied, ['.env']);
    assert.deepEqual(result.skipped, ['.env.local', '../../secrets', '.env.missing']);
    assert.equal(fs.readFileSync(path.join(target, '.env'), 'utf8'), 'A=1\n');
    assert.equal(fs.readFileSync(path.join(target, '.env.local'), 'utf8'), 'KEEP=me\n', 'an existing file is left alone');
    assert.equal(fs.existsSync(path.join(target, '.env.test')), false, 'a file that was not asked for is not copied');
    assert.deepEqual(projects.copyEnvFiles(source, target, []), { copied: [], skipped: [] });
  } finally { rm(source); rm(target); }
});

test('recursive env discovery and copying preserve paths and skip hidden directories, dependencies and symlinks', () => {
  const t = setup();
  const source = tmpDir('axiboard-env-src-');
  const target = tmpDir('axiboard-env-dst-');
  const outside = tmpDir('axiboard-env-outside-');
  const nested = path.join('apps', 'web', '.env');
  const sample = path.join('apps', 'web', '.env.example');
  try {
    for (const name of [nested, sample, 'node_modules/pkg/.env', 'apps/web/node_modules/pkg/.env', '.git/.env', '.claude/worktrees/feature/backend/.env', 'apps/web/.hidden/.env', 'vendor/pkg/.env', '.venv/.env', 'venv/.env']) {
      fs.mkdirSync(path.dirname(path.join(source, name)), { recursive: true });
      fs.writeFileSync(path.join(source, name), 'A=1\n');
    }
    fs.writeFileSync(path.join(outside, '.env'), 'KEEP=me\n');
    fs.symlinkSync(outside, path.join(source, 'linked'), 'dir');
    fs.symlinkSync(path.join(outside, '.env'), path.join(source, '.env.link'));
    assert.deepEqual(projects.listEnvFiles(source), [nested, sample]);
    assert.deepEqual(projects.defaultEnvSelection(source), [nested]);
    const hiddenEnv = path.join('.claude', 'worktrees', 'feature', 'backend', '.env');
    assert.deepEqual(projects.copyEnvFiles(source, target, [hiddenEnv]), { copied: [], skipped: [hiddenEnv] });
    assert.equal(fs.existsSync(path.join(target, '.claude')), false);
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [nested], skipped: [] });
    assert.equal(fs.readFileSync(path.join(target, nested), 'utf8'), 'A=1\n');
    assert.equal(fs.existsSync(path.join(target, sample)), false);
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [], skipped: [nested] });

    fs.rmSync(path.join(target, 'apps'), { recursive: true });
    fs.symlinkSync(outside, path.join(target, 'apps'), 'dir');
    assert.deepEqual(projects.copyEnvFiles(source, target, [nested]), { copied: [], skipped: [nested] });
    assert.equal(fs.existsSync(path.join(outside, 'web')), false);
    assert.equal(fs.readFileSync(path.join(outside, '.env'), 'utf8'), 'KEEP=me\n');
  } finally { rm(source); rm(target); rm(outside); t.cleanup(); }
});

test('a new worktree gets the .env files the caller picked', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo('axiboard-repo-env-');
  try {
    fs.writeFileSync(path.join(repo, '.env'), 'TOKEN=abc\n');
    fs.writeFileSync(path.join(repo, '.env.local'), 'PORT=3000\n');
    fs.writeFileSync(path.join(repo, '.env.example'), 'TOKEN=\n');
    const nestedEnv = path.join('apps', 'web', '.env');
    fs.mkdirSync(path.dirname(path.join(repo, nestedEnv)), { recursive: true });
    fs.writeFileSync(path.join(repo, nestedEnv), 'NESTED=1\n');

    const created = await projects.createProject({
      name: 'Env Feature',
      folders: [{ path: repo, mode: 'worktree', copyEnv: ['.env', '.env.local', nestedEnv] }],
    });
    assert.equal(created.ok, true);
    assert.deepEqual(created.errors, []);
    const wt = created.project.folders[0];
    assert.equal(fs.readFileSync(path.join(wt.path, '.env'), 'utf8'), 'TOKEN=abc\n');
    assert.equal(fs.readFileSync(path.join(wt.path, '.env.local'), 'utf8'), 'PORT=3000\n');
    assert.equal(fs.readFileSync(path.join(wt.path, nestedEnv), 'utf8'), 'NESTED=1\n');
    assert.equal(fs.existsSync(path.join(wt.path, '.env.example')), false, 'an unticked file stays behind');

    // Attaching a second repo without copyEnv leaves its .env behind.
    const other = makeRepo('axiboard-repo-env2-');
    try {
      fs.writeFileSync(path.join(other, '.env'), 'X=1\n');
      const attached = await projects.attachFolder(created.project.id, { path: other, mode: 'worktree' });
      assert.equal(attached.ok, true);
      const wt2 = attached.project.folders.find(f => f.sourcePath === path.resolve(other));
      assert.equal(fs.existsSync(path.join(wt2.path, '.env')), false, 'nothing is copied unless it was asked for');
      gitIn(other, 'worktree', 'remove', '--force', wt2.path);
    } finally { rm(other); }

    gitIn(repo, 'worktree', 'remove', '--force', wt.path);
  } finally { rm(repo); t.cleanup(); }
});

// --- Scheduled tasks ---

test('createSchedule: a project schedule lives under its track, a folder schedule under its cwd', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'Digest' });
    const a = projects.createSchedule({ name: 'Morning', prompt: 'do it', projectId: project.id, trackId: track.id, every: 'day', atHour: 9, atMinute: 0 });
    assert.equal(a.error, undefined);
    assert.equal(a.schedule.trackId, track.id);
    assert.equal(a.schedule.cwd, null, 'project schedules store no cwd');
    assert.equal(a.schedule.enabled, true);
    const b = projects.createSchedule({ name: 'Folder', prompt: 'do it', cwd: t.root, every: '15m' });
    assert.equal(b.error, undefined);
    assert.equal(b.schedule.projectId, null);
    assert.equal(b.schedule.cwd, t.root);
    // Only the project's own schedules ride on its node.
    const node = projects.buildProjectTree(false).projects.find(p => p.id === project.id);
    assert.deepEqual(node.schedules.map(s => s.name), ['Morning']);
    assert.equal(projects.listSchedules().length, 2);
  } finally { t.cleanup(); }
});

test('createSchedule rejects what it cannot run', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    assert.match(projects.createSchedule({ prompt: 'x', projectId: project.id, every: 'day' }).error, /name/i);
    assert.match(projects.createSchedule({ name: 'x', projectId: project.id, every: 'day' }).error, /prompt/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, every: 'fortnight' }).error, /when/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, every: 'day', atHour: 25 }).error, /atHour/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: project.id, trackId: 'nope', every: 'day' }).error, /Track/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', projectId: 'nope', every: 'day' }).error, /Project/);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', every: 'day' }).error, /folder/i);
    assert.match(projects.createSchedule({ name: 'x', prompt: 'x', cwd: '/definitely/not/here', every: 'day' }).error, /Not a directory/);
  } finally { t.cleanup(); }
});

test('updateSchedule: timing fields are replaced as a set, a folder schedule has no track, cron is one-way', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { schedule } = projects.createSchedule({ name: 'Weekly', prompt: 'x', projectId: project.id, every: 'week', atHour: 10, atMinute: 30, weekday: 5 });
    const moved = projects.updateSchedule(schedule.id, { every: '15m' });
    assert.equal(moved.schedule.every, '15m');
    assert.equal(moved.schedule.atHour, null, 'old timing does not linger');
    assert.equal(moved.schedule.weekday, null);
    const folder = projects.createSchedule({ name: 'F', prompt: 'x', cwd: t.root, every: 'hour' });
    assert.match(projects.updateSchedule(folder.schedule.id, { trackId: 'any' }).error, /folder schedule/);
    // An imported cron keeps its string until a preset replaces it.
    t.db.rows.schedules.push({ id: 'legacy', name: 'L', projectId: null, trackId: null, cwd: t.root, prompt: 'x', every: 'cron', cron: '*/5 * * * *', enabled: 1, catchUp: 0, created: '2026-09-01T00:00:00.000Z' });
    assert.equal(projects.updateSchedule('legacy', { name: 'Legacy' }).schedule.cron, '*/5 * * * *');
    const replaced = projects.updateSchedule('legacy', { every: 'hour', atMinute: 5 });
    assert.equal(replaced.schedule.cron, null);
    assert.equal(replaced.schedule.every, 'hour');
    assert.equal(projects.updateSchedule('missing', { name: 'x' }).error, 'Schedule not found');
    const before = t.notifications();
    projects.updateSchedule(schedule.id, {});
    assert.equal(t.notifications(), before, 'an empty patch is a no-op');
  } finally { t.cleanup(); }
});

test('dueSchedules: fires at the minute, skips off, done project, done track, and a run still going', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T' });
    const mk = (name, extra) => projects.createSchedule({ name, prompt: 'x', projectId: project.id, every: 'day', atHour: 9, atMinute: 0, ...extra }).schedule;
    const general = mk('general');
    const inTrack = mk('in track', { trackId: track.id });
    const off = mk('off', { enabled: false });
    const nine = new Date(2026, 8, 9, 9, 0, 0);
    const names = (ids) => ids.map(id => t.db.getSchedule(id).name).sort();
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general', 'in track']);
    assert.deepEqual(projects.dueSchedules(new Date(2026, 8, 9, 9, 1, 0)), [], 'not at 9:01');
    assert.equal(projects.schedulePausedReason(t.db.getSchedule(off.id)), 'off');
    projects.updateTrack(track.id, { status: 'done' });
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general'], 'a done track pauses its schedule');
    assert.equal(projects.schedulePausedReason(t.db.getSchedule(inTrack.id)), 'track done');
    projects.updateTrack(track.id, { status: 'active' });
    projects.updateProject(project.id, { status: 'done' });
    assert.deepEqual(projects.dueSchedules(nine), [], 'a done project pauses all of them');
    projects.updateProject(project.id, { status: 'active' });
    // Reopening resumed them with nothing stored.
    assert.deepEqual(names(projects.dueSchedules(nine)), ['general', 'in track']);
    projects.recordScheduleRun(general.id, 'sess-1');
    assert.deepEqual(names(projects.dueSchedules(nine, (id) => id === 'sess-1')), ['in track'], 'still working: skipped');
    assert.deepEqual(names(projects.dueSchedules(nine, () => false)), ['general', 'in track'], 'finished: fires again');
    assert.deepEqual(t.db.rows.meta.get('sess-1').scheduleId, general.id, 'the session remembers its schedule');
  } finally { t.cleanup(); }
});

test('resolveScheduleLaunch runs where the track starts, and a folder schedule in its folder', async () => {
  const t = setup();
  try {
    const sub = path.join(t.root, 'sub');
    fs.mkdirSync(sub);
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T', cwd: path.join(project.root), cli: 'codex' });
    const s = projects.createSchedule({ name: 'x', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour' }).schedule;
    const launch = projects.resolveScheduleLaunch(s.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.target.projectId, project.id);
    assert.equal(launch.target.trackId, track.id);
    assert.equal(launch.runtime, 'codex', 'the track CLI unless the schedule names one');
    const own = projects.createSchedule({ name: 'y', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour', cli: 'claude' }).schedule;
    assert.equal(projects.resolveScheduleLaunch(own.id).runtime, 'claude');
    const f = projects.createSchedule({ name: 'f', prompt: 'go', cwd: sub, every: 'hour' }).schedule;
    const fl = projects.resolveScheduleLaunch(f.id);
    assert.equal(fl.target.projectPath, sub);
    assert.equal(fl.target.projectId, null);
    assert.equal(projects.resolveScheduleLaunch('missing').error, 'Schedule not found');
  } finally { t.cleanup(); }
});

test('schedule configuration stays per CLI while inherited project folders and track CLIs move', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Configured schedules' });
    const sub = path.join(project.root, 'working');
    fs.mkdirSync(sub);
    const { track } = projects.createTrack(project.id, { name: 'Run', cli: 'claude' });
    const sessionConfig = { claude: { permissionMode: null, chrome: false }, codex: { codexModel: 'saved-model' } };
    const { schedule } = projects.createSchedule({ name: 'Configured', prompt: 'Do it', every: 'hour', projectId: project.id, trackId: track.id, sessionConfig });
    assert.deepEqual(schedule.sessionConfig, sessionConfig);
    let launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.runtime, 'claude');
    projects.updateProject(project.id, { defaultCwd: sub });
    launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, sub, 'track without a cwd follows the project default');
    projects.updateTrack(track.id, { cwd: project.root, cli: 'codex' });
    launch = projects.resolveScheduleLaunch(schedule.id);
    assert.equal(launch.target.projectPath, project.root);
    assert.equal(launch.runtime, 'codex');
    assert.deepEqual(launch.schedule.sessionConfig, sessionConfig, 'a CLI change preserves both sets of custom settings');
    const preview = projects.resolveScheduleContext({ projectId: project.id, trackId: track.id });
    assert.deepEqual(preview.target, launch.target);
    assert.equal(preview.runtime, launch.runtime);
    const updated = projects.updateSchedule(schedule.id, { sessionConfig: { codex: sessionConfig.codex } });
    assert.deepEqual(updated.schedule.sessionConfig, { codex: sessionConfig.codex }, 'resetting Claude keeps Codex choices');
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { codex: { permissionMode: 'plan' } } }).error, /Unsupported codex setting/);
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { claude: { chrome: 'false' } } }).error, /on or off/);
    assert.match(projects.updateSchedule(schedule.id, { sessionConfig: { claude: { runtime: 'codex' } } }).error, /Unsupported/);
    assert.deepEqual(projects.updateSchedule(schedule.id, { name: 'Renamed' }).schedule.sessionConfig, { codex: sessionConfig.codex });
  } finally { t.cleanup(); }
});

test('deleting a track moves its schedules to General; deleting the project removes them', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Sched' });
    const { track } = projects.createTrack(project.id, { name: 'T' });
    const s = projects.createSchedule({ name: 'x', prompt: 'go', projectId: project.id, trackId: track.id, every: 'hour' }).schedule;
    projects.deleteTrack(track.id);
    assert.equal(t.db.getSchedule(s.id).trackId, null);
    assert.equal(projects.deleteSchedule('missing').error, 'Schedule not found');
    assert.equal(projects.deleteSchedule(s.id).ok, true);
    assert.equal(t.db.getSchedule(s.id), null);
  } finally { t.cleanup(); }
});

test('importLegacySchedules: one folder schedule per file, pointing at the file, once', async () => {
  const t = setup();
  try {
    const scanned = [
      { filePath: path.join(t.root, '.claude/commands/schedule-hn.md'), projectPath: t.root, name: 'HN', cron: '*/5 * * * *', enabled: false },
      { filePath: path.join(t.root, '.claude/commands/schedule-hourly.md'), projectPath: t.root, name: 'Hourly', cron: '0 * * * *', enabled: true },
      { filePath: '/gone/.claude/commands/schedule-x.md', projectPath: '/gone', name: 'Gone', cron: '0 * * * *', enabled: true },
    ];
    assert.equal(projects.importLegacySchedules(scanned), 2, 'a folder that no longer exists is skipped');
    const rows = projects.listSchedules();
    const hn = rows.find(r => r.name === 'HN');
    assert.equal(hn.every, 'cron');
    assert.equal(hn.cron, '*/5 * * * *', 'no preset fits: the cron is kept');
    assert.equal(hn.enabled, false, 'a disabled file imports as off');
    assert.equal(hn.projectId, null);
    assert.equal(hn.cwd, t.root);
    assert.equal(hn.sourceFile, scanned[0].filePath);
    assert.match(hn.prompt, /Read that file/);
    assert.ok(hn.prompt.includes(scanned[0].filePath));
    const hourly = rows.find(r => r.name === 'Hourly');
    assert.equal(hourly.every, 'hour', 'a cron a preset fits becomes that preset');
    assert.equal(hourly.atMinute, 0);
    assert.equal(hourly.cron, null);
    assert.equal(projects.importLegacySchedules(scanned), 0, 'never twice');
    assert.equal(projects.listSchedules().length, 2);
    assert.equal(projects.deleteSchedule(hn.id).ok, true);
    assert.equal(projects.importLegacySchedules(scanned), 0, 'deleted schedules do not return');
    assert.equal(projects.listSchedules().length, 1);
  } finally { t.cleanup(); }
});

test('legacy schedules retry after empty and partial scans without repeating successful imports', () => {
  const t = setup();
  try {
    // A build that used the global flag may have recorded an incomplete scan.
    t.db.setSetting('schedules_imported_from_files', { at: '2026-09-01T00:00:00Z', count: 0 });
    assert.equal(projects.importLegacySchedules([]), 0);
    const offline = path.join(t.root, 'offline');
    const scanned = [
      { filePath: path.join(t.root, 'schedule-ready.md'), projectPath: t.root, cron: '0 * * * *' },
      { filePath: path.join(offline, 'schedule-later.md'), projectPath: offline, cron: '0 9 * * *' },
    ];
    assert.equal(projects.importLegacySchedules([...scanned, scanned[0]]), 1, 'duplicates in one scan import once');
    const ready = projects.listSchedules()[0];
    projects.updateSchedule(ready.id, { name: 'Edited task', enabled: false });
    fs.mkdirSync(offline);
    // The next launch discovers the previously unavailable folder.
    projects.init({ db: t.db, log: { info() {}, error() {} } });
    assert.equal(projects.importLegacySchedules(scanned), 1);
    assert.equal(projects.listSchedules().length, 2);
    assert.equal(t.db.getSchedule(ready.id).name, 'Edited task');
    assert.equal(t.db.getSchedule(ready.id).enabled, 0);
    assert.equal(projects.importLegacySchedules(scanned), 0);
  } finally { t.cleanup(); }
});


test('legacy CLI settings survive import, editing and launch without inheriting folder overrides', () => {
  const t = setup();
  try {
    const config = require(srcPaths.file('public/session-config'));
    const claude = require(srcPaths.file('harnesses/claude'));
    const { parseFrontmatter } = require(srcPaths.file('schedule-runner'));
    const { meta } = parseFrontmatter(`---
cron: 0 * * * *
cli:
  permission-mode: dontAsk
  allowed-tools: Read,Bash(git status:*)
  append-system-prompt: Follow the task instructions exactly.
  add-dirs: /one, /two
  model: old-model
  max-budget-usd: 2.50
---
Do the task.`);
    const source = { filePath: path.join(t.root, 'schedule-custom.md'), projectPath: t.root, ...meta };
    assert.equal(projects.importLegacySchedules([source]), 1);
    const row = projects.listSchedules()[0];
    assert.equal(row.cli, 'claude');
    const saved = row.sessionConfig.claude;
    assert.equal(saved.permissionMode, 'dontAsk');
    assert.equal(saved.allowedTools, 'Read,Bash(git status:*)');
    assert.equal(saved.appendSystemPrompt, meta.cli['append-system-prompt']);
    assert.equal(saved.addDirs, '/one, /two');
    assert.equal(saved.model, 'old-model', 'the old runner passed --model, so the model carries over');
    assert.equal(saved.effort, '', 'effort did not exist before, so it is pinned unset');
    assert.equal(saved.maxBudgetUsd, undefined, 'budget is deliberately omitted');
    const options = config.resolveOptions('claude', {
      permissionMode: 'bypassPermissions', dangerouslySkipPermissions: true,
      worktree: true, worktreeName: 'new-default', chrome: true, mcpEmulation: true,
      preLaunchCmd: 'other-prefix', addDirs: '/other',
      allowedTools: 'Bash', appendSystemPrompt: 'other instructions',
      model: 'folder-model', effort: 'max',
    }, saved);
    assert.deepEqual(options, { ...saved, claudeConfigDir: '' }, 'all previous launch defaults are explicitly pinned; the Claude account is the project\'s');
    const args = claude.buildLaunchArgs({ sessionId: 'imported', isNew: true, options: { ...options, initialPrompt: row.prompt, scheduleId: row.id } });
    assert.equal(args[args.indexOf('--model') + 1], 'old-model');
    assert.ok(!args.includes('--effort'), 'a folder effort does not reach an imported schedule');
    assert.ok(!args.includes('--print'));
    assert.ok(!args.includes('--max-budget-usd'));
    assert.ok(!args.includes('--worktree'));
    assert.ok(!args.includes('--chrome'));
    assert.ok(!args.includes('--dangerously-skip-permissions'));
    assert.equal(args[args.indexOf('--permission-mode') + 1], 'dontAsk');
    assert.equal(args[args.indexOf('--allowedTools') + 1], saved.allowedTools);
    assert.equal(args[args.indexOf('--append-system-prompt') + 1], saved.appendSystemPrompt);
    assert.deepEqual(args.slice(args.indexOf('--add-dir'), args.indexOf('--add-dir') + 4), ['--add-dir', '/one', '--add-dir', '/two']);
    assert.equal(args.at(-1), row.prompt);
    assert.deepEqual(projects.updateSchedule(row.id, { sessionConfig: row.sessionConfig }).schedule.sessionConfig, row.sessionConfig);
    projects.updateSchedule(row.id, { sessionConfig: { claude: { permissionMode: 'plan' } } });
    assert.equal(projects.importLegacySchedules([source]), 0);
    assert.deepEqual(projects.listSchedules()[0].sessionConfig, { claude: { permissionMode: 'plan' } });
  } finally { t.cleanup(); }
});

test('legacy omitted options preserve old defaults and invalid settings retry independently', () => {
  const t = setup();
  try {
    const defaults = { filePath: path.join(t.root, 'schedule-defaults.md'), projectPath: t.root, cron: '0 * * * *' };
    const bad = { ...defaults, filePath: path.join(t.root, 'schedule-bad.md'), cli: { 'permission-mode': 'invalid' } };
    const explicitDefault = { ...defaults, filePath: path.join(t.root, 'schedule-explicit.md'), cli: { 'permission-mode': 'default' } };
    assert.equal(projects.importLegacySchedules([bad, defaults, explicitDefault]), 2);
    const row = projects.listSchedules().find(s => s.sourceFile === defaults.filePath);
    assert.equal(row.sessionConfig.claude.permissionMode, 'acceptEdits');
    assert.equal(row.sessionConfig.claude.allowedTools, 'Bash,Read,Write,Edit,Glob,Grep,WebFetch,WebSearch');
    assert.equal(projects.listSchedules().find(s => s.sourceFile === explicitDefault.filePath).sessionConfig.claude.permissionMode, null);
    assert.ok(!t.db.getImportedScheduleFiles().includes(bad.filePath));
    bad.cli['permission-mode'] = 'plan';
    assert.equal(projects.importLegacySchedules([bad, defaults]), 1, 'fixed files can be retried');
  } finally { t.cleanup(); }
});

// --- Git Graph tab: boundary check + delegation into git-graph-service.js ---

const gitGraphService = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));

function initGitGraphServiceFor(t) {
  gitGraphService.init({ db: t.db, log: { info() {}, error() {} }, git: realGit });
}

test('every Git Graph projects.js wrapper rejects a folderPath not attached to the project', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  const other = makeRepo('axiboard-other-repo-');
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph boundary', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;

    const calls = [
      () => projects.projectGitGraph(id, other, {}),
      () => projects.projectGitGraphCommitDetail(id, other, 'deadbeef'),
      () => projects.projectGitGraphCompareDetail(id, other, 'deadbeef', 'beefdead'),
      () => projects.projectGitGraphFileAtRevision(id, other, 'HEAD', 'README.md'),
      () => projects.projectGitGraphFileDiffBetween(id, other, 'HEAD', null, 'README.md'),
      () => projects.projectGitGraphRepoConfig(id, other),
      () => projects.setProjectGitGraphRepoConfig(id, other, { showTags: false }),
      () => projects.trustProjectGitGraphRepoConfig(id, other, true),
      () => projects.projectGitGraphRemotes(id, other),
      () => projects.projectGitGraphTagDetails(id, other, 'v1'),
      () => projects.projectGitGraphAvatarUrl(id, other, 'a@b.com'),
      () => projects.runProjectGitGraphAction(id, other, 'addTag', {}),
      async () => projects.cancelProjectGitGraphAction(id, other, 'addTag'), // sync throw; async wrapper turns it into a rejection
      () => projects.exportProjectGitGraphRepoConfig(id, other),
      () => projects.projectGitGraphUserDetails(id, other),
    ];
    for (const call of calls) {
      await assert.rejects(call(), /not attached/, `${call} should reject a folderPath not attached to the project`);
    }
  } finally {
    rm(other);
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraph delegates to git-graph-service for an attached repository and returns real commits', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph delegation', folders: [{ path: repo, mode: 'in-place' }] });
    const result = await projects.projectGitGraph(created.project.id, repo, { limit: 10 });
    assert.equal(result.ok, true);
    assert.ok(result.commits.some(c => c.subject === 'init'));
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraphCommitDetail/CompareDetail/FileAtRevision/FileDiffBetween all delegate for an attached repository', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph reads', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    const head = (await realGit.logWithParents(repo, { limit: 1 }))[0].hash;

    const detail = await projects.projectGitGraphCommitDetail(id, repo, head);
    assert.equal(detail.ok, true);
    assert.equal(detail.commit.subject, 'init');

    const compare = await projects.projectGitGraphCompareDetail(id, repo, head, null);
    assert.equal(compare.ok, true);

    const atRevision = await projects.projectGitGraphFileAtRevision(id, repo, head, 'README.md');
    assert.equal(atRevision.ok, true);
    assert.match(atRevision.content, /hello/);

    const diffBetween = await projects.projectGitGraphFileDiffBetween(id, repo, head, null, 'README.md');
    assert.equal(diffBetween.ok, true);
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraphRepoConfig/setProjectGitGraphRepoConfig persist through the same db as the rest of projects.js', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph config', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    const before = await projects.projectGitGraphRepoConfig(id, repo);
    assert.equal(before.config.customDisplayName, null);

    await projects.setProjectGitGraphRepoConfig(id, repo, { customDisplayName: 'My repo' });
    const after = await projects.projectGitGraphRepoConfig(id, repo);
    assert.equal(after.config.customDisplayName, 'My repo');
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('setProjectGitGraphRepoConfig propagates git-graph-service\'s unknown-field rejection through the boundary wrapper', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph unknown field', folders: [{ path: repo, mode: 'in-place' }] });
    await assert.rejects(
      projects.setProjectGitGraphRepoConfig(created.project.id, repo, { thisFieldDoesNotExist: true }),
      /Unknown Git Graph repository setting/,
    );
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('exportProjectGitGraphRepoConfig writes .axiboard-git-graph.json at the attached repo\'s root', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph export', folders: [{ path: repo, mode: 'in-place' }] });
    const id = created.project.id;
    await projects.setProjectGitGraphRepoConfig(id, repo, { customDisplayName: 'Exported repo' });

    const { ok, path: written } = await projects.exportProjectGitGraphRepoConfig(id, repo);
    assert.equal(ok, true);
    assert.equal(written, path.join(repo, '.axiboard-git-graph.json'));
    const onDisk = JSON.parse(fs.readFileSync(written, 'utf8'));
    assert.equal(onDisk.customDisplayName, 'Exported repo');
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('projectGitGraphUserDetails reads the attached repo\'s local git identity', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  initGitGraphServiceFor(t);
  try {
    const created = await projects.createProject({ name: 'Git Graph user details', folders: [{ path: repo, mode: 'in-place' }] });
    const { ok, details } = await projects.projectGitGraphUserDetails(created.project.id, repo);
    assert.equal(ok, true);
    assert.deepEqual(details.local, { name: 'Test', email: 'test@example.com' });
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('runProjectGitGraphAction dispatches through git-graph-service to a stubbed whitelisted action', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const repo = makeRepo();
  gitGraphService.init({
    db: t.db,
    log: { info() {}, error() {} },
    git: realGit,
    gitActions: { ACTIONS: { noop: { run: async (dir, params) => ({ echoedDir: dir, echoedParams: params }) } } },
  });
  try {
    const created = await projects.createProject({ name: 'Git Graph action', folders: [{ path: repo, mode: 'in-place' }] });
    const result = await projects.runProjectGitGraphAction(created.project.id, repo, 'noop', { hello: 'world' });
    assert.equal(result.ok, true);
    assert.equal(result.echoedDir, repo);
    assert.deepEqual(result.echoedParams, { hello: 'world' });
  } finally {
    rm(repo);
    t.cleanup();
  }
});

test('other modules add sections to the managed block, inside its markers', () => {
  const withSection = projects.managedBlock('Shop', '/work/shop', ['/work/api'], '## Code graph (codebase-memory-mcp)\nA table.');
  const end = withSection.indexOf('<!-- /axiboard:managed -->');
  assert.ok(withSection.indexOf('## Code graph') > withSection.indexOf('## Attached folders'));
  assert.ok(withSection.indexOf('A table.\n') < end);
  assert.equal(projects.managedBlock('Shop', '/work/shop', ['/work/api']), projects.managedBlock('Shop', '/work/shop', ['/work/api'], ''), 'no section, no change');
});

test('two repositories of the same name get a worktree folder each', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const base = tmpDir('axiboard-same-name-');
  try {
    const sources = ['a', 'b'].map((side) => {
      const dir = path.join(base, side, 'core');
      fs.mkdirSync(path.dirname(dir), { recursive: true });
      fs.renameSync(makeRepo(), dir);
      return dir;
    });
    const { project, errors } = await projects.createProject({ name: 'Twins', folders: sources.map(p => ({ path: p, mode: 'worktree' })) });
    assert.deepEqual(errors, []);
    assert.deepEqual(project.folders.map(f => [path.relative(project.root, f.path), f.sourcePath]), [
      [path.join('repos', 'core'), sources[0]],
      [path.join('repos', 'core-2'), sources[1]],
    ]);
  } finally { rm(base); t.cleanup(); }
});

test('a repository and its submodule each get a worktree on the project\'s branch', { skip: !haveGit && 'git not installed' }, async () => {
  const t = setup();
  const source = makeRepo();
  const app = makeRepo();
  try {
    gitIn(app, '-c', 'protocol.file.allow=always', 'submodule', 'add', '-q', source, 'libs/core');
    gitIn(app, 'commit', '-q', '-m', 'submodule');
    const sub = path.join(app, 'libs', 'core');
    const { project, errors } = await projects.createProject({ name: 'With sub', folders: [{ path: app, mode: 'worktree' }, { path: sub, mode: 'worktree' }] });
    assert.deepEqual(errors, []);
    assert.deepEqual(project.folders.map(f => [path.basename(f.path), f.branch, f.sourcePath]), [
      [path.basename(app), 'with-sub', app],
      ['core', 'with-sub', sub],
    ]);
  } finally { rm(app); rm(source); t.cleanup(); }
});

test('a deleted project keeps its plan as files: in its folder, else in the data folder, else it is not deleted', async () => {
  const t = setup();
  const data = tmpDir('axiboard-data-');
  const savedDataDir = process.env.AXIBOARD_DATA_DIR;
  process.env.AXIBOARD_DATA_DIR = data;
  try {
    const make = async (name) => {
      const { project } = await projects.createProject({ name });
      projects.applyPlanOps(project.id, [{ op: 'add_todo', text: `Todo of ${name}` }]);
      return project;
    };
    // The folder is gone: into <data dir>/plan-exports/<slug>-<time>/.
    const gone = await make('Gone');
    fs.rmSync(gone.root, { recursive: true, force: true });
    const removed = projects.deleteProject(gone.id);
    assert.equal(removed.ok, true);
    assert.equal(path.dirname(removed.planExport), path.join(data, 'plan-exports'));
    assert.match(path.basename(removed.planExport), /^gone-/);
    assert.equal(fs.readFileSync(path.join(removed.planExport, 'todos.md'), 'utf8'), '# Gone todos\n\n- [ ] Todo of Gone\n');
    // Neither the folder nor the data folder can take it: the project stays.
    const stuck = await make('Stuck');
    fs.rmSync(stuck.root, { recursive: true, force: true });
    fs.writeFileSync(path.join(data, 'plan-exports-blocker'), 'a file');
    process.env.AXIBOARD_DATA_DIR = path.join(data, 'plan-exports-blocker');
    const refused = projects.deleteProject(stuck.id);
    assert.match(refused.error, /was not removed: its plan could not be kept/);
    assert.ok(t.db.getProject(stuck.id), 'still there');
    assert.deepEqual(projects.readProjectPlan(stuck.id).todos.map(x => x.text), ['Todo of Stuck']);
    // A project with an empty plan needs nothing kept.
    const empty = (await projects.createProject({ name: 'Empty' })).project;
    fs.rmSync(empty.root, { recursive: true, force: true });
    assert.equal(projects.deleteProject(empty.id).ok, true);
  } finally {
    if (savedDataDir === undefined) delete process.env.AXIBOARD_DATA_DIR; else process.env.AXIBOARD_DATA_DIR = savedDataDir;
    rm(data);
    t.cleanup();
  }
});

test('the line-based calls change a line only while it holds the text the caller saw there', async () => {
  const t = setup();
  try {
    const { project } = await projects.createProject({ name: 'Lines' });
    projects.applyPlanOps(project.id, [{ op: 'add_todo', text: 'First' }, { op: 'add_todo', text: 'Second' }]);
    // Another window adds a todo at the top: line 0 now holds "Zero".
    projects.applyPlanOps(project.id, [{ op: 'add_todo', text: 'Zero', after: null }]);
    assert.match(projects.setPlanItem(project.id, 'todos', 0, true, 'First').error, /changed meanwhile/);
    assert.match(projects.editPlanItem(project.id, 'todos', 0, 'Renamed', 'First').error, /changed meanwhile/);
    assert.deepEqual(projects.readProjectPlan(project.id).todos.map(x => [x.text, x.done]), [['Zero', false], ['First', false], ['Second', false]]);
    assert.deepEqual(projects.setPlanItem(project.id, 'todos', 1, true, 'First'), { ok: true, text: 'First' });
    assert.deepEqual(projects.editPlanItem(project.id, 'todos', 2, 'Second one', 'Second'), { ok: true, text: 'Second one', previous: 'Second' });
    // Without the text, as callers made before it.
    assert.equal(projects.setPlanItem(project.id, 'todos', 0, true).ok, true);
  } finally { t.cleanup(); }
});
