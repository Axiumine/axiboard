// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/main/projects.ts, seventh part: the .gitignore block of the project folder when it cannot be read or is half there, a
// repository of a folder row with little in it, the calls that take no options, and the lines of a diff that are staged.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');
const { spawnSync } = require('child_process');
const { setup } = require('../testing/projects-fixture');

const projects = require(srcPaths.file('projects'));
const gitGraphService = require(srcPaths.file('git-graph-service'));
const realGit = require(srcPaths.file('git'));
const diffModel = require('../shared/src/git-diff-model');

const GIT = ['/usr/bin/git', '/usr/local/bin/git', '/opt/homebrew/bin/git'].find((file) => fs.existsSync(file));
const skip = !GIT && 'git not installed';

function gitIn(repo, ...args) {
  const r = spawnSync(GIT, args, { cwd: repo, encoding: 'utf8' });
  if (r.status !== 0) throw new Error(r.stderr || `git ${args[0]} failed`);
  return r.stdout.trim();
}

function makeRepo(t) {
  const repo = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-g-'));
  t.after(() => fs.rmSync(repo, { recursive: true, force: true }));
  gitIn(repo, 'init', '-q', '-b', 'main');
  gitIn(repo, 'config', 'user.email', 'test@example.com');
  gitIn(repo, 'config', 'user.name', 'Test');
  fs.writeFileSync(path.join(repo, 'README.md'), 'one\ntwo\nthree\n');
  gitIn(repo, 'add', 'README.md');
  gitIn(repo, 'commit', '-q', '-m', 'init');
  return repo;
}

async function projectWith(t, { gitActions } = {}) {
  const env = setup();
  t.after(() => env.cleanup());
  const repo = makeRepo(t);
  gitGraphService.init({ db: env.db, log: { info() {}, error() {} }, git: realGit, ...(gitActions ? { gitActions } : {}) });
  const created = await projects.createProject({ name: 'Git cov g', folders: [{ path: repo, mode: 'in-place' }] });
  assert.equal(created.ok, true);
  return { id: created.project.id, project: created.project, repo, env };
}

test('a project that is not there is an error for its repositories, and for the attached folder that is asked for', () => {
  const env = setup();
  try {
    assert.throws(() => projects.projectGitFolders('nobody'), /Project not found/);
    assert.throws(() => projects.projectFolderGit('nobody'), /Project not found/);
    assert.throws(() => projects.requireAttachedFolder('nobody', '/x'), /Project not found/);
  } finally {
    env.cleanup();
  }
});

test('the .gitignore block of a project folder: nothing for a folder that is not a repository, nothing for a file that is not one or cannot be read, and an end that is missing', { skip }, async (t) => {
  const { project } = await projectWith(t);
  const row = () => ({ ...project, root: project.root });
  const plain = fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-projects-cov-g-plain-'));
  t.after(() => fs.rmSync(plain, { recursive: true, force: true }));
  assert.equal(projects.ensureProjectGitignore({ ...row(), root: plain }), false, 'not a repository');
  gitIn(project.root, 'init', '-q');
  const file = path.join(project.root, '.gitignore');
  fs.rmSync(file, { force: true });
  fs.mkdirSync(file);
  assert.equal(projects.ensureProjectGitignore(row()), false, 'a folder is not a .gitignore');
  fs.rmSync(file, { recursive: true });
  fs.writeFileSync(file, 'dist/\n');
  const read = fs.readFileSync;
  const mock = t.mock.method(fs, 'readFileSync', (target, ...rest) => {
    if (String(target) === file) throw new Error('EACCES');
    return read(target, ...rest);
  });
  assert.equal(projects.ensureProjectGitignore(row()), false, 'a file that cannot be read');
  mock.mock.restore();
  fs.writeFileSync(file, '# axiboard:managed start (the project folder\'s local files and the repositories inside it; kept by Axiboard)\nold\ndist/\n');
  assert.equal(projects.ensureProjectGitignore(row()), true);
  assert.match(fs.readFileSync(file, 'utf8'), /axiboard:managed end/, 'the block is made whole again');
});

test('a folder row with little in it is a folder in place, and the lines of a diff that are picked are staged', { skip }, async (t) => {
  const { id, repo, env } = await projectWith(t);
  env.db.rows.folders.splice(0, env.db.rows.folders.length, { projectId: id, path: repo, sortOrder: 0 });
  const info = await projects.projectGitInfo(id);
  assert.deepEqual([info.repositories[0].mode, info.repositories[0].sourcePath], ['in-place', null]);
  fs.writeFileSync(path.join(repo, 'README.md'), 'one\nchanged\nthree\nadded\n');
  const diff = await projects.projectGitDiff(id, repo, 'README.md', 'unstaged');
  const changed = diffModel.changedLineIndices(diffModel.parseUnifiedDiff(diff.diff));
  assert.ok(changed.length > 1);
  assert.deepEqual(await projects.stageProjectGitLines(id, repo, { filePath: 'README.md', side: 'unstaged', diffId: diff.diffId, lines: [changed[0]] }), { ok: true, whole: false });
  assert.match(gitIn(repo, 'diff', '--cached'), /\+changed|-two/);
  assert.deepEqual((await projects.saveProjectGitEditFile(id, repo, { filePath: 'README.md', content: 'saved\n' })).ok, true, 'a save with no version');
  assert.equal(projects.requireAttachedFolder(id, repo).path, repo);
});

test('the Git Graph and its actions take no options when none are given', { skip }, async (t) => {
  const { id, repo } = await projectWith(t, { gitActions: { ACTIONS: { noop: { run: async (dir, params) => ({ echoedParams: params }) } } } });
  assert.equal((await projects.projectGitGraph(id, repo)).ok, true);
  assert.equal((await projects.setProjectGitGraphRepoConfig(id, repo)).ok, true);
  assert.deepEqual((await projects.runProjectGitGraphAction(id, repo, 'noop')).echoedParams, {});
});
