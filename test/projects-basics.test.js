// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { tmpDir, rm } = require('../testing/projects-rig');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

function session(id, projectPath, extra = {}) {
  return { sessionId: id, projectPath, modified: '2026-09-01T00:00:00.000Z', summary: id, ...extra };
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
