// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts where test/projects.test.js does not go, first part: the sections other modules add to a brief, the
// modules told when a project is deleted, files and folders that cannot be written, a Claude account, a picture that
// cannot be kept, the start-up pass over every brief, and a repository that cannot be attached as a worktree.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { makeFakeDb } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const hooks = require(srcPaths.file('src/main/project-hooks'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

/** The module started on an in-memory database, with a log that keeps what it is told. */
function start(t, { global = {}, ctx = {} } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  const db = makeFakeDb({ global: { projectsRoot: root, ...global } });
  const errors = [];
  projects.init({
    db,
    log: { info() {}, error: (...args) => errors.push(args.map(String).join(' ')) },
    buildProjectsFromCache: () => [],
    notifyRendererProjectsChanged() {},
    iconsDir: path.join(root, '.project-icons'),
    ...ctx,
  });
  return { root, db, errors };
}

function makeRepo(t, name) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), `axiboard-${name}-`));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  const git = (...args) => {
    const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
    if (r.status !== 0) throw new Error(r.stderr);
  };
  git('init', '-q', '-b', 'main');
  git('config', 'user.email', 'test@example.com');
  git('config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), '# hi\n');
  git('add', 'README.md');
  git('commit', '-q', '-m', 'init');
  return repo;
}

test('a section another module adds is in the brief; one that fails or says nothing is not, and the failure is logged', async (t) => {
  const env = start(t);
  projects.addBriefSection(() => '## Extra rule\nDo it.\n');
  projects.addBriefSection(() => {
    throw new Error('bad section');
  });
  projects.addBriefSection(() => 5);
  projects.addBriefSection(() => '   ');
  projects.addBriefSection('not a function');
  const { project } = await projects.createProject({ name: 'Sections' });
  await projects.syncProjectBrief(project.id);
  const brief = fs.readFileSync(path.join(project.root, 'CLAUDE.md'), 'utf8');
  assert.match(brief, /## Extra rule\nDo it\./);
  assert.ok(env.errors.some((line) => line.includes('a brief section failed')));
});

test('the modules told of a deleted project hear its id and its folder, and one that fails does not stop the others', async (t) => {
  const env = start(t);
  const heard = [];
  projects.onProjectDeleted(() => {
    throw new Error('listener failed');
  });
  projects.onProjectDeleted((event) => heard.push(event));
  projects.onProjectDeleted('not a function');
  const { project } = await projects.createProject({ name: 'Deleted' });
  assert.equal(projects.deleteProject(project.id).ok, true);
  assert.deepEqual(heard, [{ projectId: project.id, root: project.root }]);
  assert.ok(env.errors.some((line) => line.includes('a project listener failed')));
});

test('a module may keep a project from being deleted, and cleans up with its rows when it is', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Kept' });
  let refusal = 'Kept was not removed: a job runs.';
  const cleaned = [];
  hooks.beforeProjectDeleted(({ id, name }) => (refusal && id === project.id ? { error: refusal } : { clean: () => cleaned.push([name, env.db.getProject(id)]) }));
  hooks.beforeProjectDeleted(() => ({ clean: () => cleaned.push('second') }));
  assert.deepEqual(projects.deleteProject(project.id), { error: refusal });
  assert.equal(env.db.getProject(project.id).name, 'Kept');
  assert.deepEqual(cleaned, []);
  refusal = '';
  assert.equal(projects.deleteProject(project.id).ok, true);
  assert.deepEqual(cleaned, [['Kept', null], 'second']);
});

test('the modules that ask hear that a session was filed under a project, not that it left', async (t) => {
  start(t);
  let heard = 0;
  hooks.onSessionFiled(() => {
    heard++;
  });
  const { project } = await projects.createProject({ name: 'Filing' });
  assert.deepEqual(projects.assignSession('s1', project.id), { ok: true });
  assert.equal(heard, 1);
  assert.deepEqual(projects.assignSession('s1', null), { ok: true });
  assert.equal(heard, 1);
});

test('templates that cannot be copied are said in the log, and the list is empty', (t) => {
  const templatesDir = path.join(os.tmpdir(), `axiboard-no-templates-${process.pid}`);
  t.after(() => {
    fs.rmSync(templatesDir, { recursive: true, force: true });
  });
  const env = start(t, { ctx: { templatesDir } });
  t.mock.method(fs, 'writeFileSync', () => {
    throw new Error('ENOSPC: no way');
  });
  assert.deepEqual(projects.listTemplates().templates, []);
  assert.ok(env.errors.some((line) => line.includes('could not seed templates')));
  t.mock.restoreAll();
  t.mock.method(fs, 'cpSync', () => {
    throw new Error('Electron reads no archive with it');
  });
  assert.equal(projects.listTemplates().templates.length, 3, 'nothing half copied stays in the way of the next time');
});

test('the brief that cannot be written, a project folder that cannot be made, and a start-up pass that meets every kind of failure', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Brief' });
  assert.deepEqual(await projects.saveBrief('nobody', 'text'), { error: 'Project not found' });
  assert.deepEqual(await projects.saveBrief(project.id, 5), { error: 'Brief must be text' });
  fs.rmSync(path.join(project.root, 'AGENTS.md'));
  fs.mkdirSync(path.join(project.root, 'AGENTS.md'));
  assert.match((await projects.saveBrief(project.id, 'text')).error, /Could not write the brief: /);
  await projects.syncProjectBrief(project.id);
  assert.ok(env.errors.some((line) => line.includes('could not update')));
  assert.equal(await projects.syncProjectBrief('nobody'), undefined);

  // The root of the projects is a file: nothing can be made in it.
  const blocked = path.join(env.root, 'blocked-root');
  fs.writeFileSync(blocked, 'a file');
  env.db.getSetting = (key) => (key === 'global' ? { projectsRoot: blocked } : null);
  assert.match((await projects.createProject({ name: 'Cannot' })).error, /^Could not create /);
});

test('the pass over every brief at start goes on after a project that fails, and a list it cannot read ends it', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'One' });
  const real = env.db.listProjects;
  env.db.listProjects = () => {
    throw new Error('database is locked');
  };
  await projects.syncAllProjectBriefs();
  assert.ok(env.errors.some((line) => line.includes('could not list projects to sync briefs')));
  env.db.listProjects = () => [real()[0], { id: 'broken', name: 'Broken', root: project.root, status: 'active' }, { id: 'worse', name: 'Worse', root: undefined }];
  const getProject = env.db.getProject;
  env.db.getProject = (id) => {
    if (id === 'broken') throw new Error('row unreadable');
    return getProject(id);
  };
  const folders = env.db.listProjectFolders;
  env.db.listProjectFolders = (id) => {
    if (id === 'broken') throw new Error('folders unreadable');
    return folders(id);
  };
  env.errors.length = 0;
  fs.rmSync(path.join(project.root, 'local.sh'), { force: true });
  const write = fs.writeFileSync;
  t.mock.method(fs, 'writeFileSync', (file, ...rest) => {
    if (String(file).endsWith('local.sh')) throw new Error('EACCES: no way');
    return write(file, ...rest);
  });
  await projects.syncAllProjectBriefs();
  assert.ok(env.errors.some((line) => line.includes('could not sync the brief for Broken')));
  assert.ok(env.errors.some((line) => line.includes('could not rename')));
  assert.ok(env.errors.some((line) => line.includes('could not create local.sh for One')));
});

test('the Claude account of a project, the ones the app knows, and a picture that cannot be kept', async (t) => {
  const env = start(t, { ctx: { isClaudeAccount: (id) => id === '/home/me/.claude-work' } });
  const updateProject = env.db.updateProject;
  env.db.updateProject = (id, patch) => {
    const done = updateProject(id, patch);
    if ('claudeConfigDir' in patch) env.db.getProject(id).claudeConfigDir = patch.claudeConfigDir;
    return done;
  };
  const { project } = await projects.createProject({ name: 'Account' });
  assert.equal(projects.claudeAccountOf(project.id), null);
  assert.match(projects.updateProject(project.id, { claudeConfigDir: '/unknown' }).error, /not known/);
  assert.equal(projects.updateProject(project.id, { claudeConfigDir: '/home/me/.claude-work' }).ok, true);
  assert.equal(projects.claudeAccountOf(project.id), '/home/me/.claude-work');
  assert.equal(projects.updateProject(project.id, { claudeConfigDir: null }).ok, true);
  assert.equal(projects.claudeAccountOf(project.id), null);
  assert.equal(projects.claudeAccountOf('nobody'), null);

  assert.equal(env.errors.length, 0);
});

/** A picture the window could have made: a PNG of the size the app keeps. */
function icon() {
  const bytes = Buffer.alloc(40);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(bytes, 0);
  bytes.write('IHDR', 12, 'latin1');
  bytes.writeUInt32BE(256, 16);
  bytes.writeUInt32BE(256, 20);
  return bytes.toString('base64');
}

test('a picture that cannot be kept is refused with the reason; one that cannot be removed is said in the log, and the project goes on', async (t) => {
  const env = start(t);
  const { project } = await projects.createProject({ name: 'Pictured' });
  assert.match(projects.setProjectIcon(project.id, 'not a png').error, /256 × 256 PNG/);
  assert.deepEqual(projects.setProjectIcon('nobody', null), { error: 'Project not found' });

  const rename = fs.renameSync;
  t.mock.method(fs, 'renameSync', (from, to) => {
    if (String(from).endsWith('.partial')) throw new Error('ENOSPC: no space left');
    return rename(from, to);
  });
  assert.match(projects.setProjectIcon(project.id, icon()).error, /^Could not save the icon: ENOSPC/);
  t.mock.restoreAll();
  assert.equal(projects.setProjectIcon(project.id, icon()).ok, true);

  const remove = fs.rmSync;
  t.mock.method(fs, 'rmSync', (target, ...rest) => {
    if (String(target).endsWith('.png')) throw new Error('EBUSY: in use');
    return remove(target, ...rest);
  });
  assert.equal(projects.setProjectIcon(project.id, null).ok, true);
  assert.ok(env.errors.some((line) => line.includes('could not remove an old icon')));
  assert.equal(projects.deleteProject(project.id).ok, true);
  assert.ok(env.errors.some((line) => line.includes('could not remove the icon')));
});

test('a worktree is not made of a folder that is not the root of its repository, nor when git cannot add it', { skip }, async (t) => {
  const env = start(t);
  const repo = makeRepo(t, 'wt-source');
  fs.mkdirSync(path.join(repo, 'sub'));
  const { project } = await projects.createProject({ name: 'Worktrees' });
  const checkout = spawnSync(GIT, ['checkout', '-q', '-b', 'worktrees'], { cwd: repo, encoding: 'utf8' });
  assert.equal(checkout.status, 0, checkout.stderr);
  assert.match((await projects.attachFolder(project.id, { path: path.join(repo, 'sub'), mode: 'worktree' })).error, /is not the root of a git repository/);
  assert.match((await projects.attachFolder(project.id, { path: repo, mode: 'worktree' })).error, /git worktree add failed/);
  assert.ok(env.db.listProjectFolders(project.id).every((folder) => folder.mode !== 'worktree'));
});

test('a worktree whose hook fails is attached, and the hook is said', { skip: skip || process.platform === 'win32' }, async (t) => {
  const env = start(t);
  const repo = makeRepo(t, 'wt-hook');
  fs.writeFileSync(path.join(repo, '.git', 'hooks', 'post-checkout'), '#!/bin/sh\necho HOOK-SAYS-NO >&2\nexit 1\n', { mode: 0o755 });
  const made = await projects.createProject({ name: 'Hooked', folders: [{ path: repo, mode: 'worktree' }] });
  assert.deepEqual(made.errors, []);
  assert.equal(made.warnings.length, 1);
  assert.match(made.warnings[0], /The worktree is there, but a hook of it failed: [\s\S]*HOOK-SAYS-NO/);
  assert.equal(env.db.listProjectFolders(made.project.id).filter((folder) => folder.mode === 'worktree').length, 1);

  const { project } = await projects.createProject({ name: 'Hooked later' });
  const attached = await projects.attachFolder(project.id, { path: repo, mode: 'worktree' });
  assert.equal(attached.ok, true);
  assert.match(attached.warning, /HOOK-SAYS-NO/);
});
