// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/worktrees.ts, what moving, repairing, pruning, attaching and reading a worktree answer when the worktree or its folder
// is not as expected, and how a user command is run and stopped.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const { EventEmitter } = require('node:events');
const assert = require('node:assert/strict');
const childProcess = require('child_process');
const fs = require('fs');
const os = require('os');
const path = require('path');

const projects = require(srcPaths.file('projects'));
const worktrees = require(srcPaths.file('worktrees'));

// Git by its full path: a test does not run what a folder of PATH might hold.
const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';
const quiet = { info() {}, error() {} };

function makeFakeDb(projectsRoot) {
  const rows = { projects: [], folders: [], tracks: [], settings: new Map() };
  return {
    rows,
    getSetting: (key) => (key === 'global' ? { projectsRoot } : (rows.settings.get(key) ?? null)),
    setSetting: (key, value) => {
      rows.settings.set(key, value);
    },
    listProjects: () => rows.projects.map((r) => ({ ...r })),
    getProject: (id) => rows.projects.find((r) => r.id === id) || null,
    getProjectBySlug: (slug) => rows.projects.find((r) => r.slug === slug) || null,
    insertProject: (row) => {
      rows.projects.push({ ...row, sharedBranch: row.sharedBranch ? 1 : 0 });
    },
    updateProject: (id, patch) => {
      const row = rows.projects.find((r) => r.id === id);
      if (!row) return 0;
      for (const key of ['name', 'status', 'sharedBranch', 'branchName', 'defaultCwd', 'snoozedUntil', 'snoozedAt', 'modified']) {
        if (key in patch) row[key] = patch[key];
      }
      return 1;
    },
    listProjectFolders: (projectId) => rows.folders.filter((f) => f.projectId === projectId).sort((a, b) => a.sortOrder - b.sortOrder),
    listAllProjectFolders: () => rows.folders.slice(),
    upsertProjectFolder: (row) => {
      const i = rows.folders.findIndex((f) => f.projectId === row.projectId && f.path === row.path);
      const clean = { mode: 'in-place', sourcePath: null, branch: null, sortOrder: 0, ...row };
      if (i === -1) rows.folders.push(clean);
      else rows.folders[i] = clean;
    },
    deleteProjectFolder: (projectId, p) => {
      rows.folders = rows.folders.filter((f) => !(f.projectId === projectId && f.path === p));
    },
    listTracks: (projectId) => rows.tracks.filter((t) => t.projectId === projectId),
    listAllTracks: () => rows.tracks.slice(),
    getTrack: (id) => rows.tracks.find((t) => t.id === id) || null,
    insertTrack: (row) => {
      rows.tracks.push({ ...row });
    },
    updateTrack: () => 1,
    setSessionAssignment() {},
    listPlanLinks: () => [],
    listSchedules: () => [],
    listSchedulesByProject: () => [],
  };
}

function gitIn(dir, ...args) {
  const r = childProcess.spawnSync(GIT, args, { cwd: dir, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function makeRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  gitIn(dir, 'init', '-q', '-b', 'main');
  gitIn(dir, 'config', 'user.email', 'test@example.com');
  gitIn(dir, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(dir, 'README.md'), '# hello\n');
  gitIn(dir, 'add', 'README.md');
  gitIn(dir, 'commit', '-q', '-m', 'init');
  return dir;
}

async function setup(t) {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-wts-cov-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const workspace = path.join(base, 'workspace');
  const app = makeRepo(path.join(workspace, 'app'));
  const db = makeFakeDb(path.join(base, 'projects'));
  projects.init({ db, log: quiet, buildProjectsFromCache: () => [] });
  worktrees.init({ db, log: quiet, projects, codexHome: () => path.join(base, 'codex-home') });
  const created = await projects.createProject({ name: 'Demo', folders: [{ path: workspace, mode: 'in-place' }] });
  assert.equal(created.ok, true);
  return { base, workspace, app, db, projectId: created.project.id };
}

const makeWorktree = async (t, env, branch) => {
  const made = await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch, attach: true });
  assert.equal(made.ok, true, made.error);
  return made.worktree.path;
};
/** A bare clone in `proj/.git` with its worktree `proj/main` attached to the project: git lists the bare folder as the main worktree. */
async function hosted(env) {
  const root = path.join(env.base, 'hosted-root');
  fs.mkdirSync(root, { recursive: true });
  gitIn(root, 'clone', '-q', '--bare', env.app, path.join(root, '.git'));
  const main = path.join(root, 'main');
  gitIn(root, '--git-dir', path.join(root, '.git'), 'worktree', 'add', '-q', main, 'main');
  const attached = await projects.attachFolder(env.projectId, { path: main, mode: 'in-place' });
  assert.equal(attached.ok, true, attached.error);
  return { root, bare: path.join(root, '.git'), main };
}

function fakeChild() {
  return Object.assign(new EventEmitter(), {
    stdout: new EventEmitter(),
    stderr: new EventEmitter(),
    pid: 2147483646,
    killed: 0,
    kill() {
      this.killed += 1;
      setImmediate(() => this.emit('close', null));
    },
  });
}

/** What an environment variable was, put back after the test. */
function keepEnv(t, ...names) {
  const saved = names.map((name) => [name, process.env[name]]);
  t.after(() => {
    for (const [name, value] of saved) {
      if (value === undefined) delete process.env[name];
      else process.env[name] = value;
    }
  });
}

test('a worktree is moved to ~ or a folder under ~, from a path that is typed, and not to where nothing or the same place or a folder with files is meant', { skip: process.platform === 'win32' && 'POSIX paths' }, async (t) => {
  const env = await setup(t);
  keepEnv(t, 'HOME');
  const home = path.join(env.base, 'home');
  fs.mkdirSync(home);
  process.env.HOME = home;
  const wt = await makeWorktree(t, env, 'topic');
  const plain = (await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch: 'plain' })).worktree.path;
  assert.equal((await worktrees.moveWorktree(env.projectId, wt, 42)).error, 'Choose where to move the worktree');
  assert.deepEqual(await worktrees.moveWorktree(env.projectId, wt, wt), { ok: true, path: wt });
  assert.match((await worktrees.moveWorktree(env.projectId, wt, '~')).error, /already exists/);
  assert.deepEqual(await worktrees.moveWorktree(env.projectId, wt, '~/moved'), { ok: true, path: path.join(home, 'moved') });
  assert.deepEqual(await worktrees.moveWorktree(env.projectId, plain, '~/plain'), { ok: true, path: path.join(home, 'plain') });
  fs.rmSync(path.join(home, 'moved'), { recursive: true, force: true });
  assert.match((await worktrees.moveWorktree(env.projectId, path.join(home, 'moved'), 'x')).error, /not a worktree of this project|folder is missing/);
});

test('a worktree whose folder is gone is not moved, and a repair is for the worktrees of the repository, with a list or without one', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  fs.rmSync(wt, { recursive: true, force: true });
  assert.match((await worktrees.moveWorktree(env.projectId, wt, 'elsewhere')).error, /folder is missing/);
  const stray = path.join(env.base, 'stray');
  fs.mkdirSync(stray);
  fs.writeFileSync(path.join(stray, '.git'), 'not a pointer\n');
  assert.match((await worktrees.repairWorktrees(env.projectId, env.app, [stray])).error, /is not a worktree of app/);
  assert.equal((await worktrees.repairWorktrees(env.projectId, env.app, 'no list')).ok, true);
});

test('a worktree folder that is gone is previewed for pruning with or without a branch, and detached from the project when asked', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  env.db.upsertProjectFolder({ projectId: env.projectId, path: wt, mode: 'worktree', sourcePath: null, branch: null, sortOrder: 9 });
  fs.rmSync(wt, { recursive: true, force: true });
  const preview = await worktrees.prunePreview(env.projectId, env.app);
  assert.deepEqual(preview.staleFolders, [{ path: wt, branch: '' }]);
  assert.deepEqual(await worktrees.pruneWorktrees(env.projectId, env.app, { detachStale: true }), { ok: true, pruned: 1, detached: 1 });
});

test('a worktree that is attached is attached already, and a folder that is gone, a bare repository and a folder with no .git cannot be read', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  assert.deepEqual(await worktrees.attachToProject(env.projectId, wt), { ok: true, alreadyAttached: true });
  const { root } = await hosted(env);
  await assert.rejects(worktrees.worktreeChanges(env.projectId, root), /A bare repository has no files checked out/);
  await assert.rejects(worktrees.worktreeFileDiff(env.projectId, root, 'a.txt'), /The worktree folder is gone/);
  await assert.rejects(worktrees.worktreeFileDiff(env.projectId, wt), /File path is required/);
  fs.rmSync(path.join(wt, '.git'));
  await assert.rejects(worktrees.worktreeChanges(env.projectId, wt), /not a git checkout/);
  fs.rmSync(wt, { recursive: true, force: true });
  await assert.rejects(worktrees.worktreeChanges(env.projectId, wt), /The worktree folder is gone/);
});

test('a repository with no commit has no last commit to show', { skip }, async (t) => {
  const env = await setup(t);
  const fresh = path.join(env.workspace, 'fresh');
  fs.mkdirSync(fresh);
  gitIn(fresh, 'init', '-q', '-b', 'main');
  const changes = await worktrees.worktreeChanges(env.projectId, fresh);
  assert.deepEqual([changes.ok, changes.lastCommit, changes.changesTotal], [true, null, 0]);
});

test('a command runs in cmd on Windows, is stopped by kill, and by the group on other systems, whatever the shell is told by SHELL', async (t) => {
  keepEnv(t, 'SHELL', 'ComSpec');
  const real = Object.getOwnPropertyDescriptor(process, 'platform');
  t.after(() => Object.defineProperty(process, 'platform', real));
  const calls = [];
  t.mock.method(childProcess, 'spawn', (file, args, options) => {
    calls.push([file, args, options.detached]);
    return fakeChild();
  });
  delete process.env.SHELL;
  delete process.env.ComSpec;
  assert.equal((await worktrees.runUserCommand('echo hi', os.tmpdir(), {}, { timeoutMs: 5 })).timedOut, true);
  Object.defineProperty(process, 'platform', { value: 'win32', configurable: true });
  assert.equal((await worktrees.runUserCommand('echo hi', os.tmpdir(), {}, { timeoutMs: 5 })).timedOut, true);
  assert.deepEqual(calls, [
    ['/bin/sh', ['-lc', 'echo hi'], true],
    ['cmd.exe', ['/d', '/s', '/c', 'echo hi'], false],
  ]);
});

test('a command that fails and then closes is answered once, with its first answer', async (t) => {
  const child = fakeChild();
  t.mock.method(childProcess, 'spawn', () => child);
  const answer = worktrees.runUserCommand('echo hi', os.tmpdir());
  child.emit('error', new Error('spawn failed'));
  child.emit('close', 0);
  assert.deepEqual(await answer, { ok: false, code: null, timedOut: false, output: 'spawn failed' });
});

test('a hook that takes too long, or cannot be started, says so in the answer of the command that runs it', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  const timer = global.setTimeout;
  t.mock.method(global, 'setTimeout', (fn, ms, ...rest) => timer(fn, ms >= 600000 ? 5 : ms, ...rest));
  t.mock.method(childProcess, 'spawn', () => fakeChild());
  worktrees.setSettings(env.projectId, { postCreateCmd: 'sleep 1000' });
  assert.equal((await worktrees.runPostCreate(env.projectId, wt)).error, 'The post-create command timed out');
  t.mock.restoreAll();
  worktrees.setSettings(env.projectId, { postCreateCmd: 'echo \0 nul' });
  assert.equal((await worktrees.runPostCreate(env.projectId, wt)).error, 'The post-create command could not start');
});

test('the environment of a hook has no branch for a detached worktree', { skip: process.platform === 'win32' && 'POSIX shell' }, async (t) => {
  const env = await setup(t);
  const made = await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'detached', attach: true });
  worktrees.setSettings(env.projectId, { postCreateCmd: 'printf "[%s]" "$AXIBOARD_BRANCH"' });
  assert.deepEqual(await worktrees.runPostCreate(env.projectId, made.worktree.path), { ok: true, output: '[]' });
});
