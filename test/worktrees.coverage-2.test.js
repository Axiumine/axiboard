// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/worktrees.ts, more of what test/worktrees.test.js and test/worktrees.coverage.test.js leave out: the defaults a module
// falls back to, settings that are not as they should be, the names and paths made from a ref, a copy that cannot read or make a
// folder, and what the list says of a bare repository, two repositories of one name and a worktree whose folder is gone.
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

test('a module started with no log, no codex folder and no command environment falls back to the console and to CODEX_HOME or ~/.codex', { skip }, async (t) => {
  const env = await setup(t);
  const info = t.mock.method(console, 'info', () => {});
  worktrees.init({ db: env.db, projects });
  assert.equal((await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'detached' })).ok, true);
  assert.match(String(info.mock.calls[0].arguments[0]), /created/);
  const codex = path.join(env.base, 'codex-env');
  const home = path.join(env.base, 'home');
  const saved = { CODEX_HOME: process.env.CODEX_HOME, HOME: process.env.HOME };
  t.after(() => {
    for (const [key, value] of Object.entries(saved)) {
      if (value === undefined) delete process.env[key];
      else process.env[key] = value;
    }
  });
  const kind = (dir) => worktrees.worktreeKind({ isMain: false, path: dir }, env.app, { root: env.base }, null);
  fs.mkdirSync(path.join(codex, 'worktrees', 'a'), { recursive: true });
  fs.mkdirSync(path.join(home, '.codex', 'worktrees', 'b'), { recursive: true });
  process.env.CODEX_HOME = codex;
  assert.equal(kind(path.join(codex, 'worktrees', 'a')), 'codex');
  delete process.env.CODEX_HOME;
  process.env.HOME = home;
  assert.equal(kind(path.join(home, '.codex', 'worktrees', 'b')), 'codex');
});

test('the settings drop what is not a pattern, stop at 50 patterns, and take no patch that is not an object', { skip }, async (t) => {
  const env = await setup(t);
  const cleaned = worktrees.normalizeSettings({ copyPatterns: [1, null, ' .env ', '.env', '../x', '/abs'], copyIgnores: Array.from({ length: 60 }, (_, i) => `p${i}`) });
  assert.deepEqual(cleaned.copyPatterns, ['.env']);
  assert.equal(cleaned.copyIgnores.length, 50);
  assert.deepEqual(worktrees.setSettings(env.projectId, 'junk').settings, worktrees.getSettings(env.projectId).defaults);
});

test('the post-create command for agents is off until it is saved as true, and a patch without the field keeps it', { skip }, async (t) => {
  const env = await setup(t);
  assert.equal(worktrees.getSettings(env.projectId).settings.postCreateForAgents, false);
  assert.equal(worktrees.normalizeSettings({ postCreateForAgents: 'yes' }).postCreateForAgents, false);
  assert.equal(worktrees.setSettings(env.projectId, { postCreateForAgents: true }).settings.postCreateForAgents, true);
  // As an installed phone saves: the fields it knows, one by one.
  assert.equal(worktrees.setSettings(env.projectId, { postCreateCmd: 'npm ci' }).settings.postCreateForAgents, true);
  assert.equal(worktrees.setSettings(env.projectId, { postCreateForAgents: false }).settings.postCreateForAgents, false);
  // What start_session reads of them, from the worktree it has made.
  worktrees.setSettings(env.projectId, { postCreateForAgents: true });
  const made = await worktrees.createWorktree(env.projectId, { repoPath: env.app, mode: 'new', branch: 'setup' });
  assert.deepEqual([made.postCreateCmd, made.postCreateForAgents], ['npm ci', true]);
});

test('a folder name, a template and a path of a repository that is only ".git" are made from what is there, with a name for a ref that has none', (t) => {
  assert.equal(worktrees.refFolderName(null), '');
  assert.equal(worktrees.renderPathTemplate('a-$INDEX-$REF_NAME', { REF_NAME: 'x' }), 'a--x');
  const free = worktrees.suggestPathFor(worktrees.DEFAULT_PATH_TEMPLATE, { mainPath: '.git', ref: '', projectRoot: '/p' });
  assert.ok(free.endsWith(`.git.worktrees${path.sep}worktree`), free);
  t.mock.method(fs, 'existsSync', () => true);
  assert.throws(() => worktrees.suggestPathFor('$BASE_PATH-x', { mainPath: '/r/app', ref: 'x', projectRoot: '/p' }), /Could not find a free folder/);
});

test('a folder that cannot be read has no repositories in it', () => {
  assert.deepEqual(worktrees.findNestedRepos(path.join(os.tmpdir(), 'axiboard-wts-no-such-folder')), []);
});

test('files whose folder cannot be read or made are skipped or left, and the others in the tree are still copied', { skip: process.platform === 'win32' && 'POSIX paths' }, (t) => {
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-wts-cov2-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const source = path.join(base, 'source');
  const target = path.join(base, 'target');
  fs.mkdirSync(path.join(source, 'a'), { recursive: true });
  fs.mkdirSync(path.join(source, 'b'), { recursive: true });
  fs.writeFileSync(path.join(source, 'a', 'one.txt'), '1');
  fs.writeFileSync(path.join(source, 'b', 'two.txt'), '2');
  fs.mkdirSync(target);
  worktrees.init({ db: {}, log: quiet, projects });
  const mkdir = fs.mkdirSync;
  t.mock.method(fs, 'mkdirSync', (dir, ...rest) => {
    if (String(dir) === path.join(target, 'a')) throw Object.assign(new Error('read-only'), { code: 'EACCES' });
    return mkdir(dir, ...rest);
  });
  const readdir = fs.readdirSync;
  t.mock.method(fs, 'readdirSync', (dir, ...rest) => {
    if (String(dir) === path.join(source, 'b')) throw Object.assign(new Error('denied'), { code: 'EACCES' });
    return readdir(dir, ...rest);
  });
  assert.deepEqual(worktrees.copyMatchingFiles(source, target, ['a/one.txt', 'b/two.txt']), { copied: [], skipped: ['a/one.txt'] });
});

test('a bare repository and two repositories with one name are listed in a steady order, and a folder that is gone and a file that is gone are listed too', { skip }, async (t) => {
  const env = await setup(t);
  const { root } = await hosted(env);
  makeRepo(path.join(env.workspace, 'other', 'app'));
  const wt = await makeWorktree(t, env, 'gone');
  fs.rmSync(wt, { recursive: true, force: true });
  fs.rmSync(path.join(env.app, 'README.md'));
  const listed = await worktrees.listProjectWorktrees(env.projectId);
  const apps = listed.repositories.filter((repo) => repo.name === 'app');
  assert.deepEqual(
    apps.map((repo) => path.relative(env.workspace, repo.mainPath)),
    ['app', path.join('other', 'app')],
  );
  const kept = listed.repositories.find((repo) => repo.mainPath === root);
  assert.deepEqual([kept.name, kept.bare, kept.worktrees[0].exists, kept.worktrees[0].dirty], ['hosted-root', true, true, null]);
  const gone = apps[0].worktrees.find((item) => item.path === wt);
  assert.deepEqual([gone.exists, gone.dirty, gone.modified], [false, null, null]);
});

test('the date a worktree was made is its birth, else its change, else unknown, and a changed file that is gone leaves no date', { skip }, async (t) => {
  const env = await setup(t);
  const wt = await makeWorktree(t, env, 'dated');
  const real = fs.lstatSync;
  let times = { birthtimeMs: 0, ctimeMs: 1700000000000 };
  t.mock.method(fs, 'lstatSync', (file, ...rest) => {
    const stat = real(file, ...rest);
    if (String(file) !== path.join(wt, '.git')) return stat;
    return Object.defineProperties(Object.create(stat), { birthtimeMs: { value: times.birthtimeMs }, ctimeMs: { value: times.ctimeMs } });
  });
  const created = async () => (await worktrees.listProjectWorktrees(env.projectId)).repositories[0].worktrees.find((item) => item.path === wt).created;
  assert.equal(await created(), 1700000000000);
  times = { birthtimeMs: 0, ctimeMs: 0 };
  assert.equal(await created(), null);
});

test('a repository whose git folder is at the root of the disk and that git cannot list is named by that path', { skip }, async (t) => {
  const env = await setup(t);
  const real = childProcess.execFile;
  t.mock.method(childProcess, 'execFile', (file, args, ...rest) => {
    const done = rest.at(-1);
    if (file === 'git' && args.includes('--git-common-dir')) {
      setImmediate(() => done(null, '/.git\n', ''));
      return { on() {}, kill() {} };
    }
    if (file === 'git' && args[0] === 'worktree' && args[1] === 'list') {
      setImmediate(() => done(new Error('no list'), '', 'no list'));
      return { on() {}, kill() {} };
    }
    return real(file, args, ...rest);
  });
  const listed = await worktrees.listProjectWorktrees(env.projectId);
  assert.deepEqual(
    listed.repositories.map((repo) => [repo.name, repo.error]),
    [[path.parse(env.workspace).root, 'no list']],
  );
});
