// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// More of the tests of projects-basics.test.js.

const srcPaths = require('../testing/paths');
const { tmpDir, rm } = require('./helpers/projects-rig');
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

test('a new project is announced before its folders join it', async () => {
  const t = setup();
  const heard = [];
  projects.onProjectCreated((e) => heard.push(['created', e.projectId]));
  projects.onProjectCreated(() => {
    throw new Error('a listener that fails does not stop the creation');
  });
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
  } finally {
    rm(a);
    rm(b);
    t.cleanup();
  }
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
  } finally {
    t.cleanup();
  }
});

test('buildProjectTree files by explicit id, then by cwd, and leaves the rest out', async () => {
  const t = setup();
  try {
    const { project: a } = await projects.createProject({ name: 'A' });
    const { project: b } = await projects.createProject({ name: 'B' });
    t.db.rows.tracks.push({ id: 'trk', projectId: a.id, name: 'Build', cwd: null, cli: null, status: 'active', sortOrder: 0, created: '2026-09-01T00:00:00.000Z' });
    const folders = [
      {
        projectPath: '/repo/one',
        sessions: [session('s-explicit', '/repo/one', { projectId: a.id, modified: '2026-09-03T00:00:00.000Z' }), session('s-track', '/repo/one', { projectId: a.id, trackId: 'trk' }), session('s-stale-track', '/repo/one', { projectId: a.id, trackId: 'gone' }), session('s-none', '/repo/one')],
      },
      {
        projectPath: path.join(b.root, 'repos', 'x'),
        sessions: [
          session('s-cwd', path.join(b.root, 'repos', 'x'), { modified: '2026-09-02T00:00:00.000Z' }),
          // explicit id wins over the folder it sits in
          session('s-cwd-but-explicit', path.join(b.root, 'repos', 'x'), { projectId: a.id }),
        ],
      },
      { projectPath: '/repo/one', sessions: [session('s-stale-project', '/repo/one', { projectId: 'deleted' })] },
    ];
    projects.init({ db: t.db, log: { info() {}, error() {} }, buildProjectsFromCache: () => folders, notifyRendererProjectsChanged() {} });

    const tree = projects.buildProjectTree(false);
    const byName = Object.fromEntries(tree.projects.map((p) => [p.name, p]));
    assert.deepEqual(
      byName.A.sessions.map((s) => s.sessionId),
      ['s-explicit', 's-stale-track', 's-cwd-but-explicit'],
    );
    assert.deepEqual(
      byName.A.tracks[0].sessions.map((s) => s.sessionId),
      ['s-track'],
    );
    assert.deepEqual(
      byName.B.sessions.map((s) => s.sessionId),
      ['s-cwd'],
    );
    assert.equal(byName.A.sessionCount, 4);
    assert.equal(byName.A.lastActivity, '2026-09-03T00:00:00.000Z');
    assert.deepEqual(
      tree.projects.map((p) => p.name),
      ['A', 'B'],
      'most recent activity first',
    );
  } finally {
    t.cleanup();
  }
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
  } finally {
    t.cleanup();
  }
});

test('done projects sort after active ones', async () => {
  const t = setup();
  try {
    const { project: old } = await projects.createProject({ name: 'Old' });
    await projects.createProject({ name: 'New' });
    projects.updateProject(old.id, { status: 'done' });
    const tree = projects.buildProjectTree(false);
    assert.deepEqual(
      tree.projects.map((p) => [p.name, p.status]),
      [
        ['New', 'active'],
        ['Old', 'done'],
      ],
    );
  } finally {
    t.cleanup();
  }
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
  } finally {
    t.cleanup();
  }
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
  } finally {
    t.cleanup();
  }
});

test('a launch records its parent and squad', () => {
  const t = setup();
  try {
    assert.equal(projects.recordSessionLaunch('child', { launchedBy: 'parent', squadId: 'sq1', squadName: 'codex-1' }), true);
    assert.deepEqual(t.db.rows.launches, [['child', { launchedBy: 'parent', squadId: 'sq1', squadName: 'codex-1' }]]);
  } finally {
    t.cleanup();
  }
});

test('the first session of a squad has no parent and is recorded all the same', () => {
  const t = setup();
  try {
    assert.equal(projects.recordSessionLaunch('first', { squadId: 'sq1', squadName: 'claude-1' }), true);
    assert.deepEqual(t.db.rows.launches, [['first', { launchedBy: null, squadId: 'sq1', squadName: 'claude-1' }]]);
  } finally {
    t.cleanup();
  }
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
  } finally {
    t.cleanup();
  }
});

test('createTrack validates the project, name, folder and CLI', async () => {
  const t = setup();
  try {
    projects.init({
      db: t.db,
      log: { info() {}, error() {} },
      buildProjectsFromCache: () => [],
      notifyRendererProjectsChanged() {},
      isHarnessId: (id) => id === 'claude' || id === 'codex',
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
      assert.deepEqual(
        build.project.tracks.map((x) => x.name),
        ['Plan', 'Build'],
      );
    } finally {
      rm(repo);
    }
  } finally {
    t.cleanup();
  }
});
