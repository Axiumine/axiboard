// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/worktrees.ts where test/worktrees.test.js does not go: what a Worktrees tab says when git fails (a repository it
// cannot list, a worktree it cannot add, remove or move, a branch it cannot delete), a worktree that lost its .git, files
// that cannot be copied, a command that cannot be started, and the record git keeps of a worktree whose folder is gone.
// Real throwaway repositories; git itself is made to fail for one call by wrapping child_process.execFile.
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

test('the settings of a project, with the defaults beside them', { skip }, async (t) => {
  const env = await setup(t);
  const answer = worktrees.getSettings(env.projectId);
  assert.equal(answer.ok, true);
  assert.deepEqual(answer.settings, answer.defaults);
  assert.throws(() => worktrees.getSettings('no-such-project'));
});

test('a repository git cannot list is shown with its error, and a worktree without its .git still has a place in the list', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'topic');
  fs.rmSync(path.join(wt, '.git'));
  const listed = await worktrees.listProjectWorktrees(env.projectId);
  const withGit = listed.repositories.find((repo) => repo.name === 'app');
  const entry = withGit.worktrees.find((item) => item.path === wt);
  assert.equal(entry.created, null, 'no .git, no date of creation');

  failGit(t, (args) => args[0] === 'worktree' && args[1] === 'list');
  const failing = await worktrees.listProjectWorktrees(env.projectId);
  const repo = failing.repositories.find((item) => item.name === 'app');
  assert.match(repo.error, /made to fail/);
  assert.deepEqual(repo.worktrees, []);
  await assert.rejects(worktrees.requireProjectRepository(env.projectId, env.app), /not a worktree of this project/);
});

test('files that cannot be copied into a new worktree are listed as skipped, and the others are copied', { skip: process.platform === 'win32' && 'POSIX paths' }, (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-copy-cov-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const source = path.join(base, 'src');
  const target = path.join(base, 'dst');
  fs.mkdirSync(path.join(source, 'blocked'), { recursive: true });
  fs.mkdirSync(path.join(source, 'fine'), { recursive: true });
  fs.mkdirSync(path.join(target, 'fine'), { recursive: true });
  fs.writeFileSync(path.join(source, 'blocked', 'a.txt'), 'a');
  fs.writeFileSync(path.join(source, 'fine', 'b.txt'), 'b');
  fs.writeFileSync(path.join(source, 'there.txt'), 'new');
  fs.writeFileSync(path.join(target, 'there.txt'), 'old');
  fs.writeFileSync(path.join(target, 'blocked'), 'a file where the folder should be');
  const errors = [];
  worktrees.init({ db: makeFakeDb(base), log: { info() {}, error: (...a) => errors.push(a.map(String).join(' ')) }, projects, codexHome: () => base });
  const result = worktrees.copyMatchingFiles(source, target, ['blocked/*.txt', 'fine/*.txt', '*.txt']);
  assert.deepEqual(result.copied, ['fine/b.txt']);
  assert.deepEqual(result.skipped.sort(), ['blocked/a.txt', 'there.txt']);
  assert.equal(fs.readFileSync(path.join(target, 'there.txt'), 'utf8'), 'old', 'nothing is overwritten');
  assert.ok(errors.some((line) => line.includes('could not copy blocked/a.txt')));
  assert.deepEqual(worktrees.copyMatchingFiles(source, target, []), { copied: [], skipped: [] });
  assert.deepEqual(worktrees.copyMatchingFiles(path.join(base, 'nothing'), target, ['*']), { copied: [], skipped: [] });
});

test('a worktree is not made where a folder with files already is, nor where git refuses', { skip }, async (t) => {
  const env = await setup(t);
  const taken = path.join(env.base, 'taken');
  fs.mkdirSync(taken);
  fs.writeFileSync(path.join(taken, 'file.txt'), 'x');
  assert.match((await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch: 'one', path: taken })).error, /already exists/);
  const empty = path.join(env.base, 'empty');
  fs.mkdirSync(empty);
  assert.equal((await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch: 'two', path: empty })).ok, true, 'an empty folder is used');
  fs.writeFileSync(path.join(env.base, 'a-file'), 'x');
  const result = await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch: 'three', path: path.join(env.base, 'a-file', 'inside') });
  assert.equal(typeof result.error, 'string');
  assert.equal(gitIn(env.app, 'branch', '--list', 'three'), '');
});

test('a command that cannot be started answers with the reason, and one that ends with an error says so', { skip: process.platform === 'win32' && 'POSIX shell' }, async () => {
  const bad = await worktrees.runUserCommand('echo \0 nul', os.tmpdir());
  assert.deepEqual([bad.ok, bad.code, bad.timedOut], [false, null, false]);
  assert.match(bad.output, /null bytes|ERR_INVALID_ARG_VALUE/);
  const ok = await worktrees.runUserCommand('echo "$MY_VAR"', os.tmpdir(), { MY_VAR: 'hello' });
  assert.deepEqual([ok.ok, ok.output], [true, 'hello']);
});

test('a worktree that git cannot remove stays locked as it was, and the reason is the answer', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'locked-one');
  assert.equal((await worktrees.lockWorktree(env.projectId, wt, 'keep it')).ok, true);
  failGit(t, (args) => args[0] === 'worktree' && args[1] === 'remove');
  const result = await worktrees.removeWorktree(env.projectId, wt, { unlock: true, force: true });
  assert.match(result.error, /made to fail/);
  assert.equal(result.dirty, false);
  t.mock.restoreAll();
  const listed = (await worktrees.listProjectWorktrees(env.projectId)).repositories.find((repo) => repo.name === 'app');
  assert.equal(listed.worktrees.find((item) => item.path === wt).lockReason, 'keep it', 'locked again, with its reason');
});

test("the record of a worktree whose folder is gone is found in git's own folder when git will not remove it", { skip }, async (t) => {
  const env = await setup(t);
  const gone = await makeWorktree(t, env, 'gone');
  fs.rmSync(gone, { recursive: true, force: true });
  failGit(t, (args) => args[0] === 'worktree' && args[1] === 'remove');
  const removed = await worktrees.removeWorktree(env.projectId, gone);
  assert.equal(removed.ok, true, removed.error);
  t.mock.restoreAll();
  assert.ok(!fs.existsSync(path.join(env.app, '.git', 'worktrees', 'gone')), "git's record is gone");
});

test("when git's record of a folder that is gone cannot be read, the worktree cannot be removed, and says so", { skip }, async (t) => {
  const env = await setup(t);
  const gone = await makeWorktree(t, env, 'lost');
  const other = await makeWorktree(t, env, 'another');
  fs.rmSync(gone, { recursive: true, force: true });
  fs.rmSync(other, { recursive: true, force: true });
  const admin = path.join(env.app, '.git', 'worktrees');
  assert.equal(fs.readdirSync(admin).length, 2);
  failGit(t, (args) => args[0] === 'worktree' && args[1] === 'remove');
  const first = await worktrees.removeWorktree(env.projectId, gone);
  assert.equal(first.ok, true, 'its own record matches, the record of the other worktree is passed by');
  assert.equal(fs.readdirSync(admin).length, 1);
  const read = fs.readFileSync;
  t.mock.method(fs, 'readFileSync', (file, ...rest) => {
    if (String(file).startsWith(admin) && String(file).endsWith('gitdir')) throw Object.assign(new Error('EACCES'), { code: 'EACCES' });
    return read(file, ...rest);
  });
  const second = await worktrees.removeWorktree(env.projectId, other);
  assert.match(second.error, /Could not find git's record of that worktree/);
});

test('the names the module exports: the kind of a worktree and the folder a template makes', { skip }, async (t) => {
  const env = await setup(t);
  assert.equal(worktrees.renderPathTemplate('$BASE_PATH.worktrees/$REF_NAME', { BASE_PATH: '/x/app', REF_NAME: 'topic' }), '/x/app.worktrees/topic');
  const wt = await makeWorktree(t, env, 'kind');
  const context = await worktrees.requireProjectWorktree(env.projectId, wt);
  assert.equal(context.folder.path, wt);
  assert.equal(typeof worktrees.worktreeKind(context.worktree, context.mainPath, context.project, context.folder), 'string');
  await assert.rejects(worktrees.requireProjectWorktree(env.projectId, env.app), /main worktree cannot be changed here/);
  assert.equal((await worktrees.requireProjectWorktree(env.projectId, env.app, { allowMain: true })).worktree.isMain, true);
});

test('a branch that is not merged is not deleted, and the answer says it is unmerged; one that does not exist is named', { skip }, async (t) => {
  const env = await setup(t);
  gitIn(env.app, 'checkout', '-q', '-b', 'unmerged');
  fs.writeFileSync(path.join(env.app, 'work.txt'), 'work');
  gitIn(env.app, 'add', 'work.txt');
  gitIn(env.app, 'commit', '-q', '-m', 'work');
  gitIn(env.app, 'checkout', '-q', 'main');
  const refused = await worktrees.deleteBranch(env.projectId, env.app, 'unmerged');
  assert.equal(refused.unmerged, true);
  assert.match(refused.error, /not fully merged/);
  assert.deepEqual(await worktrees.deleteBranch(env.projectId, env.app, 'nothing'), { error: 'No local branch named nothing' });
  assert.deepEqual(await worktrees.deleteBranch(env.projectId, env.app, 5), { error: 'No local branch named (empty)' });
  assert.match((await worktrees.deleteBranch(env.projectId, env.app, 'main')).error, /checked out in/);
});

test("a worktree that git cannot move stays where it is, and the answer is git's", { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'mover');
  fs.writeFileSync(path.join(env.base, 'a-file'), 'x');
  const blocked = await worktrees.moveWorktree(env.projectId, wt, path.join(env.base, 'a-file', 'inside', 'mover'));
  assert.equal(typeof blocked.error, 'string');
  assert.ok(fs.existsSync(wt));
  failGit(t, (args) => args[0] === 'worktree' && args[1] === 'move');
  assert.match((await worktrees.moveWorktree(env.projectId, wt, path.join(env.base, 'new-place'))).error, /made to fail/);
  assert.ok(fs.existsSync(wt));
});
