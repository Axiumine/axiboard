// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/worktrees.ts, the operations that test/worktrees.test.js and test/worktrees.coverage.test.js leave out: what a
// worktree is made for, locked, moved, repaired, pruned, attached, read and removed, with the answers that tell why not.
const srcPaths = require('../testing/paths');
const test = require('node:test');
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

/** For the calls of git whose arguments `matches` says, git fails with `message`; the others run. */
function failGit(t, matches, message = 'fatal: made to fail') {
  const real = childProcess.execFile;
  t.mock.method(childProcess, 'execFile', (file, args, ...rest) => {
    if (file === 'git' && matches(args)) {
      const done = rest.at(-1);
      setImmediate(() => done(Object.assign(new Error(message), { code: 128 }), '', message));
      return { on() {}, kill() {} };
    }
    return real(file, args, ...rest);
  });
}

const makeWorktree = async (t, env, branch) => {
  const made = await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch, attach: true });
  assert.equal(made.ok, true, made.error);
  return made.worktree.path;
};
const create = (env, spec) => worktrees.createWorktree(env.projectId, { repoPath: env.app, ...spec });

test('a worktree is not made for a mode, a branch or a remote branch that does not fit, and says why', { skip }, async (t) => {
  const env = await setup(t);
  gitIn(env.app, 'update-ref', 'refs/remotes/origin/feature', 'HEAD');
  gitIn(env.app, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  assert.equal((await create(env, { mode: 'bogus' })).error, 'Pick what the worktree checks out');
  assert.equal((await create(env, {})).error, 'Pick what the worktree checks out');
  assert.match((await create(env, { mode: 'new', branch: '' })).error, /Not a valid branch name: \(empty\)/);
  assert.match((await create(env, { mode: 'existing', branch: '' })).error, /No local branch named \(empty\)/);
  assert.match((await create(env, { mode: 'remote', remoteBranch: 42 })).error, /No remote branch named \(empty\)/);
  assert.match((await create(env, { mode: 'remote', remoteBranch: 'origin/feature', branch: 'bad name' })).error, /Not a valid branch name: bad name/);
  assert.match((await create(env, { mode: 'remote', remoteBranch: 'origin/main' })).error, /A local branch named main already exists/);
});

test('a detached worktree starts at HEAD or at the commit asked for, and is named after it', { skip }, async (t) => {
  const env = await setup(t);
  const first = await create(env, { mode: 'detached' });
  assert.equal(first.ok, true, first.error);
  assert.match(path.basename(first.worktree.path), /^detached$/);
  const second = await create(env, { mode: 'detached', startPoint: 'main' });
  assert.equal(second.ok, true, second.error);
  assert.match(path.basename(second.worktree.path), /^main$/);
});

test('a worktree that cannot be attached says so in its warnings, and what git cannot make with a message that is not an error is still the answer', { skip }, async (t) => {
  const env = await setup(t);
  const pre = path.join(env.base, 'pre');
  fs.mkdirSync(pre);
  assert.equal((await projects.attachFolder(env.projectId, { path: pre, mode: 'in-place' })).ok, true);
  const made = await create(env, { mode: 'new', branch: 'topic', attach: true, copyEnv: 'yes', path: pre });
  assert.deepEqual([made.ok, made.attached, made.warnings], [true, false, ['Not attached to the project: That folder is already attached']]);
  t.mock.method(fs, 'mkdirSync', () => {
    throw 'a plain text';
  });
  assert.equal((await create(env, { mode: 'new', branch: 'again' })).error, 'a plain text');
});

test('a worktree is locked without a reason, a locked one is left as it is, and one with no reason is told as locked', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  assert.equal((await worktrees.unlockWorktree(env.projectId, wt)).ok, true);
  assert.equal((await worktrees.lockWorktree(env.projectId, wt)).ok, true);
  assert.equal((await worktrees.lockWorktree(env.projectId, wt, 'again')).ok, true);
  assert.deepEqual(await worktrees.removeWorktree(env.projectId, wt), { error: 'The worktree is locked', locked: true });
  assert.equal((await worktrees.moveWorktree(env.projectId, wt, 'elsewhere')).locked, true);
  assert.equal((await worktrees.unlockWorktree(env.projectId, wt)).ok, true);
  assert.equal((await worktrees.lockWorktree(env.projectId, wt, 'busy')).ok, true);
  assert.match((await worktrees.removeWorktree(env.projectId, wt)).error, /locked: busy/);
});

test('a worktree is removed with its branch when the branch is merged, and the branch is reported deleted', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'merged');
  const removed = await worktrees.removeWorktree(env.projectId, wt, { deleteBranch: true });
  assert.deepEqual([removed.ok, removed.branch, removed.branchDeleted], [true, 'merged', true]);
  assert.equal(gitIn(env.app, 'branch', '--list', 'merged'), '');
});

test('the worktrees merged into a base are found, with their reason when they cannot go: a folder that is gone, a lock, a base that is not there', { skip }, async (t) => {
  const env = await setup(t);
  gitIn(env.app, 'branch', '-m', 'trunk');
  assert.match((await worktrees.mergedWorktrees(env.projectId, env.app)).error, /no main or master branch/);
  gitIn(env.app, 'branch', '-m', 'main');
  assert.ok((await worktrees.mergedWorktrees(env.projectId, env.app, 'no-such-base')).error);
  const gone = await makeWorktree(t, env, 'gone');
  const locked = await makeWorktree(t, env, 'locked');
  const kept = await makeWorktree(t, env, 'kept');
  await worktrees.lockWorktree(env.projectId, locked, 'busy');
  fs.rmSync(gone, { recursive: true, force: true });
  gitIn(env.app, 'update-ref', 'refs/remotes/origin/main', 'HEAD');
  const found = await worktrees.mergedWorktrees(env.projectId, env.app, 'origin/main');
  const byBranch = Object.fromEntries(found.worktrees.map((item) => [item.branch, item]));
  assert.deepEqual([byBranch.gone.reason, byBranch.locked.reason, byBranch.kept.reason], ['Folder missing: prune it instead', 'Locked', '']);
  assert.equal(byBranch.kept.path, kept);
});

test('a worktree on a squashed branch goes with its branch after another check, and stays when the branch moved', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'squashed');
  for (const name of ['one', 'two']) {
    fs.writeFileSync(path.join(wt, name), name);
    gitIn(wt, 'add', name);
    gitIn(wt, 'commit', '-q', '-m', name);
  }
  gitIn(env.app, 'merge', '-q', '--squash', 'squashed');
  gitIn(env.app, 'commit', '-q', '-m', 'squash');
  const {
    base,
    worktrees: [item],
  } = await worktrees.mergedWorktrees(env.projectId, env.app);
  assert.equal(item.mergedBy, 'content');
  const kept = await worktrees.removeWorktree(env.projectId, wt, { deleteBranch: true, merged: { base, head: 'another commit' } });
  assert.match(kept.error, /has other commits since the list was made/);
  assert.equal(fs.existsSync(wt), true);
  const removed = await worktrees.removeWorktree(env.projectId, wt, { deleteBranch: true, merged: { base, head: item.head } });
  assert.deepEqual([removed.ok, removed.branchDeleted, removed.branchError], [true, true, null]);
  assert.equal(gitIn(env.app, 'branch', '--list', 'squashed'), '');
});

test('a worktree is fresh when its branch has no reflog and sits where the base does', { skip }, async (t) => {
  const env = await setup(t);
  gitIn(env.app, 'config', 'core.logAllRefUpdates', 'false');
  const same = await makeWorktree(t, env, 'same');
  const behind = await makeWorktree(t, env, 'behind');
  gitIn(env.app, 'commit', '-q', '--allow-empty', '-m', 'moves on');
  const found = await worktrees.mergedWorktrees(env.projectId, env.app);
  const byBranch = Object.fromEntries(found.worktrees.map((item) => [item.branch, item]));
  assert.deepEqual([byBranch.same.fresh, byBranch.behind.fresh], [false, false]);
  assert.equal(fs.existsSync(same) && fs.existsSync(behind), true);
  gitIn(env.app, 'reset', '-q', '--hard', 'HEAD~1');
  const again = await worktrees.mergedWorktrees(env.projectId, env.app);
  assert.deepEqual(
    again.worktrees.map((item) => item.fresh),
    [true, true],
  );
});

test('a remote branch with no folder in its name has nothing to make a local branch name from', { skip }, async (t) => {
  const env = await setup(t);
  gitIn(env.app, 'update-ref', 'refs/remotes/loose', 'HEAD');
  assert.match((await create(env, { mode: 'remote', remoteBranch: 'loose' })).error, /Not a valid branch name: \(empty\)/);
});

test('the env files asked for are copied into a new worktree, and a detached main checkout has no main branch to show', { skip }, async (t) => {
  const env = await setup(t);
  fs.writeFileSync(path.join(env.app, '.env'), 'A=1\n');
  const made = await create(env, { mode: 'new', branch: 'topic', copyEnv: ['.env'] });
  assert.deepEqual([made.ok, made.copied], [true, ['.env']]);
  assert.equal(fs.readFileSync(path.join(made.worktree.path, '.env'), 'utf8'), 'A=1\n');
  assert.equal((await worktrees.listRepoBranches(env.projectId, env.app)).mainBranch, 'main');
  gitIn(env.app, 'checkout', '-q', '--detach');
  assert.equal((await worktrees.listRepoBranches(env.projectId, env.app)).mainBranch, '');
});

test('a path that is not a path, and a repository whose git folder git cannot name, have no worktrees to use', { skip }, async (t) => {
  const env = await setup(t);
  await assert.rejects(worktrees.requireProjectRepository(env.projectId, ''), /A worktree path is required/);
  await assert.rejects(worktrees.requireProjectRepository(env.projectId, 5), /A worktree path is required/);
  failGit(t, (args) => args.includes('--git-common-dir'));
  assert.deepEqual((await worktrees.listProjectWorktrees(env.projectId)).repositories, []);
});
