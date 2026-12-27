// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts, fourth part: the changes of a project and its folders that are refused or leave nothing to do, the
// .env files of a folder and their copy, the worktrees a project makes and registers, and where a session of a project starts.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

function start(t, { global = {}, ctx = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-d-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = makeFakeDb({ global: { projectsRoot: root, ...global } });
  const errors = [];
  projects.init({
    db,
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    isHarnessId: (id) => id === 'claude',
    ...ctx,
  });
  return { root, db, errors };
}

function tempDir(t) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-d-dir-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  return dir;
}

function makeRepo(t, name) {
  const repo = tempDir(t);
  const git = (...args) => {
    const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', name);
  fs.writeFileSync(path.join(repo, 'README.md'), '# hi\n');
  fs.writeFileSync(path.join(repo, '.env'), 'A=1\n');
  git('add', 'README.md');
  git('commit', '-q', '-m', 'init');
  return repo;
}

test('a project or a folder that is not there, or a change that says nothing, is told or left as it is', async (t) => {
  const { db } = start(t);
  const dir = tempDir(t);
  const { project } = await projects.createProject({ name: 'Changes', folders: [{ path: dir }, { path: dir }] });
  assert.deepEqual(
    project.folders.map((folder) => folder.path),
    [dir],
    'a folder given twice is attached once',
  );
  assert.deepEqual(await projects.createProject(null), { error: 'Project name is required' });
  assert.deepEqual(await projects.createProject({ name: 7 }), { error: 'Project name is required' });
  assert.deepEqual(projects.updateProject('nobody', {}), { error: 'Project not found' });
  assert.deepEqual(projects.updateProject(project.id, { name: '  ' }), { error: 'Project name is required' });
  assert.equal(projects.updateProject(project.id, { branchName: 'topic' }).project.branchName, 'topic');
  assert.equal(projects.updateProject(project.id, { branchName: '   ' }).project.branchName, null);
  assert.equal(projects.updateProject(project.id, { branchName: 5 }).project.branchName, null);
  assert.match(projects.updateProject(project.id, { snoozedUntil: 5 }).error, /ISO date/);
  assert.match(projects.updateProject(project.id, { defaultCwd: path.join(dir, 'not-there') }).error, /Not a directory/);
  assert.deepEqual(projects.setStarredOrder([project.id, 5]), { error: 'Unknown project in the order' });
  assert.deepEqual(projects.setStarredOrder(['nobody']), { error: 'Unknown project in the order' });
  assert.deepEqual(projects.setStarredOrder('all'), { error: 'The order is a list of projects' });
  assert.deepEqual(await projects.attachFolder('nobody', { path: dir }), { error: 'Project not found' });
  assert.deepEqual(await projects.attachFolder(project.id, null), { error: 'Folder must be an object' });
  assert.deepEqual(await projects.detachFolder('nobody', dir), { error: 'Project not found' });
  assert.equal((await projects.detachFolder(project.id, path.join(dir, 'never-attached'))).ok, true);
  assert.equal(projects.worktreeParentFor(''), null);
  assert.equal(projects.worktreeParentFor(null), null);
  assert.equal(db.getProject(project.id).name, 'Changes');
});

test('a project row with little in it is a project that is active and in place, and one that goes while it is read is no project', async (t) => {
  const { db, root } = start(t);
  db.rows.projects.push({ id: 'raw', name: 'Raw', slug: 'raw', root, created: 't', modified: 't' });
  db.rows.folders.push({ projectId: 'raw', path: root, sortOrder: 0 });
  const node = projects.updateProject('raw', {}).project;
  assert.deepEqual([node.status, node.folders[0].mode, node.folders[0].sortOrder], ['active', 'in-place', 0]);
  const getProject = db.getProject;
  let calls = 0;
  db.getProject = (id) => (++calls === 1 ? getProject(id) : null);
  assert.equal(projects.updateProject('raw', {}).project, null);
  db.getProject = getProject;
  const heard = [];
  projects.onFolderChange((event) => heard.push(event));
  assert.equal(projects.deleteProject('raw').ok, true);
  assert.deepEqual(
    heard.map((event) => [event.folder.mode, event.folder.sourcePath, event.folder.branch, event.change]),
    [['in-place', null, null, 'detached']],
  );
});

test('the .env files of a folder: what is not a folder gives none, a big file or one that cannot be looked at is left out, and a copy that cannot be made is skipped', async (t) => {
  const { errors } = start(t);
  assert.deepEqual(projects.listEnvFiles(5), []);
  const source = tempDir(t);
  for (const folder of ['app', 'locked']) fs.mkdirSync(path.join(source, folder));
  fs.writeFileSync(path.join(source, '.env'), 'A=1');
  fs.writeFileSync(path.join(source, 'app', '.env.local'), 'B=2');
  fs.writeFileSync(path.join(source, 'app', '.env.big'), 'x'.repeat(1024 * 1024 + 1));
  fs.writeFileSync(path.join(source, 'app', '.env.gone'), 'C=3');
  fs.writeFileSync(path.join(source, 'locked', '.env'), 'D=4');
  const readdir = fs.readdirSync;
  const stat = fs.statSync;
  t.mock.method(fs, 'readdirSync', (target, ...rest) => {
    if (String(target) === path.join(source, 'locked')) throw new Error('EACCES');
    return readdir(target, ...rest);
  });
  t.mock.method(fs, 'statSync', (target, ...rest) => {
    if (String(target).endsWith('.env.gone')) throw new Error('ENOENT');
    return stat(target, ...rest);
  });
  assert.deepEqual(projects.listEnvFiles(source), ['.env', path.join('app', '.env.local')]);
  t.mock.restoreAll();
  const target = path.join(tempDir(t), 'not-made');
  assert.deepEqual(projects.copyEnvFiles(source, target, 'all'), { copied: [], skipped: [] });
  assert.deepEqual(projects.copyEnvFiles(source, target, [path.join('app', '.env.local')]), { copied: [], skipped: [path.join('app', '.env.local')] });
  assert.ok(errors.some((line) => line.includes('could not copy')));
});

test('a worktree is made on the branch of the project, or on the one asked for when each folder has its own, and is refused when its folder goes meanwhile', { skip }, async (t) => {
  const env = start(t);
  const repo = makeRepo(t, 'Tree');
  const other = makeRepo(t, 'Other');
  const third = makeRepo(t, 'Third');
  const shared = (await projects.createProject({ name: 'Shared', branchName: 'shared-branch' })).project;
  const first = await projects.attachFolder(shared.id, { path: repo, mode: 'worktree' });
  assert.equal(first.folder.branch, 'shared-branch');
  assert.match((await projects.attachFolder(shared.id, { path: repo, mode: 'worktree' })).error, /already attached on a branch/);
  fs.mkdirSync(path.join(shared.root, 'repos', path.basename(other)), { recursive: true });
  assert.match((await projects.attachFolder(shared.id, { path: other, mode: 'worktree' })).error, /already exists/);
  env.db.rows.folders.push({ projectId: shared.id, path: path.join(shared.root, 'repos', path.basename(third)), mode: 'in-place' });
  assert.match((await projects.attachFolder(shared.id, { path: third, mode: 'worktree' })).error, /That folder is already attached/);
  const own = (await projects.createProject({ name: 'Own', sharedBranch: false })).project;
  assert.equal((await projects.attachFolder(own.id, { path: other, mode: 'worktree', branch: ' topic ' })).folder.branch, 'topic');
  assert.equal((await projects.attachFolder(own.id, { path: third, mode: 'worktree' })).folder.branch, 'own');
  fs.mkdirSync(path.join(own.root, 'repos', 'clash'), { recursive: true });
  const real = fs.statSync;
  const folder = tempDir(t);
  let looks = 0;
  t.mock.method(fs, 'statSync', (target, ...rest) => (String(target) === folder && ++looks > 1 ? { isDirectory: () => false } : real(target, ...rest)));
  assert.deepEqual((await projects.createProject({ name: 'Raced', folders: [{ path: folder, mode: 'worktree' }] })).errors, [`${folder}: Not a directory: ${folder}`]);
});

test('a worktree made elsewhere is registered once, and what is wrong with it is told: no project, no folder, no repository, a folder that is there already', { skip }, async (t) => {
  start(t);
  const repo = makeRepo(t, 'Source');
  const checkout = tempDir(t);
  const { project } = await projects.createProject({ name: 'Registered' });
  assert.deepEqual(await projects.registerWorktreeFolder('nobody', {}), { error: 'Project not found' });
  assert.match((await projects.registerWorktreeFolder(project.id)).error, /Not a directory: undefined/);
  assert.match((await projects.registerWorktreeFolder(project.id, { path: checkout })).error, /Not a directory: undefined/);
  assert.match((await projects.registerWorktreeFolder(project.id, { path: checkout, sourcePath: path.join(repo, 'nowhere') })).error, /Not a directory/);
  assert.match((await projects.registerWorktreeFolder(project.id, { path: path.join(repo, 'nowhere'), sourcePath: repo })).error, /Not a directory/);
  const done = await projects.registerWorktreeFolder(project.id, { path: checkout, sourcePath: repo });
  assert.deepEqual([done.ok, done.folder.branch], [true, '']);
  assert.match((await projects.registerWorktreeFolder(project.id, { path: checkout, sourcePath: repo, branch: 'x' })).error, /already attached/);
  assert.equal(projects.worktreeParentFor(checkout), repo);
});

test('a folder that moves takes with it what started in it, and leaves alone what started elsewhere', async (t) => {
  const { db } = start(t);
  const from = tempDir(t);
  const elsewhere = tempDir(t);
  fs.mkdirSync(path.join(from, 'sub'));
  const { project } = await projects.createProject({ name: 'Moving', folders: [{ path: from }, { path: elsewhere }] });
  assert.equal(projects.updateProject(project.id, { defaultCwd: path.join(from, 'sub') }).ok, true);
  const { track } = projects.createTrack(project.id, { name: 'Elsewhere', cwd: elsewhere });
  assert.deepEqual(await projects.moveFolderPath('nobody', from, '/to'), { error: 'Project not found' });
  const to = path.join(tempDir(t), 'moved');
  const moved = await projects.moveFolderPath(project.id, from, to);
  assert.deepEqual([moved.ok, moved.moved], [true, true]);
  assert.equal(db.getProject(project.id).defaultCwd, path.join(to, 'sub'));
  assert.equal(db.getTrack(track.id).cwd, elsewhere, 'a track that started elsewhere stays');
  assert.equal((await projects.moveFolderPath(project.id, undefined, undefined)).moved, false);
});

test('where a session of a project starts: the project folder when nothing is said, and the folders to add without repeats', async (t) => {
  start(t);
  const dir = tempDir(t);
  const { project } = await projects.createProject({ name: 'Context', folders: [{ path: dir }] });
  assert.deepEqual(projects.launchContext(project.id).addDirs, [dir]);
  assert.equal(projects.launchContext('nobody'), null);
  assert.equal(projects.mergeAddDirs('a, b'), 'a,b');
  assert.equal(projects.mergeAddDirs('', ['x', 'x', 'y']), 'x,y');
  assert.equal(projects.mergeAddDirs(null, null), '');
});

test('a track needs its project and a name, a CLI the app knows, and changes only what it is told to', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Tracked' });
  assert.deepEqual(projects.createTrack('nobody', { name: 'x' }), { error: 'Project not found' });
  assert.deepEqual(projects.createTrack(project.id, null), { error: 'Track name is required' });
  assert.match(projects.createTrack(project.id, { name: 'Bad', cwd: '/not/there/at/all' }).error, /Not a directory/);
  assert.match(projects.createTrack(project.id, { name: 'Bad', cli: 'nonsense' }).error, /Unknown CLI/);
  const { track } = projects.createTrack(project.id, { name: 'Good', cli: 'claude' });
  assert.deepEqual(projects.updateTrack('nobody', {}), { error: 'Track not found' });
  assert.match(projects.updateTrack(track.id, { cli: 'nonsense' }).error, /Unknown CLI/);
  assert.equal(projects.updateTrack(track.id, { sortOrder: 'last' }).track.sortOrder, 0);
  assert.equal(projects.updateTrack(track.id, {}).ok, true);
  assert.equal(projects.updateTrack(track.id, null).ok, true);
  env.db.rows.tracks.push({ id: 'orphan', projectId: 'gone', name: 'Orphan' });
  assert.deepEqual(projects.updateTrack('orphan', { name: 'x' }), { error: 'Project not found' });
});
