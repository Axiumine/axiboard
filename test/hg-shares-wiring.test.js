// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the shares are reached: the calls of the Worktrees view routed by the scoped project id (hg-share-wiring.ts),
// the trust of what they attach (vcs-trust.ts), and a share detached with its folder (hg-share-detach.ts).
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { spawnSync } = require('child_process');
const fx = require('../testing/hg-fixtures');
const srcPaths = require('../testing/paths');
const { setup } = require('../testing/hg-share-fixtures');

const { worktreesByVcs } = require(srcPaths.file('hg-share-wiring'));
const { trustingScoped } = require(srcPaths.file('vcs-trust'));
const { shareAware } = require(srcPaths.file('hg-share-detach'));

const skip = { skip: fx.skip };
const exists = (file) => fs.existsSync(file);
// eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, as every hook of this repository
const noGit = spawnSync('git', ['--version']).status !== 0 && 'git not installed';

function gitRepo(dir) {
  fs.mkdirSync(dir, { recursive: true });
  // eslint-disable-next-line sonarjs/no-os-command-from-path -- git from the PATH, in a temporary repository
  const git = (...args) => spawnSync('git', ['-c', 'user.name=T', '-c', 'user.email=t@example.com', ...args], { cwd: dir });
  const run = (...args) => assert.equal(git(...args).status, 0);
  run('init', '-q', '-b', 'main');
  run('commit', '-q', '--allow-empty', '-m', 'init');
  return dir;
}

test("a plain id asks Git, the Mercurial tab's asks the shares", { skip: fx.skip || noGit }, async (t) => {
  const p = await setup(t);
  const tool = gitRepo(path.join(p.workspace, 'tool'));
  const names = async (id) => (await worktreesByVcs.listProjectWorktrees(id)).repositories.map((repo) => repo.name);
  assert.deepEqual(await names(p.projectId), ['tool']);
  assert.deepEqual(await names(`hg:${p.projectId}`), ['app']);
  assert.equal((await worktreesByVcs.getSettings(`hg:${p.projectId}`)).ok, true);

  // The new worktree: by the id's version control, else by what the folder is.
  const inHg = await worktreesByVcs.createWorktree(`hg:${p.projectId}`, { repoPath: p.app, mode: 'new', branch: 'a' });
  const forAgent = await worktreesByVcs.createWorktree(p.projectId, { repoPath: p.app, mode: 'new', branch: 'b' });
  const inGit = await worktreesByVcs.createWorktree(p.projectId, { repoPath: tool, mode: 'new', branch: 'c' });
  assert.deepEqual([inHg.ok, forAgent.ok, inGit.ok], [true, true, true]);
  assert.equal(exists(path.join(forAgent.worktree.path, '.hg', 'sharedpath')), true);
  assert.equal(exists(path.join(inGit.worktree.path, '.git')), true);
  await assert.rejects(worktreesByVcs.createWorktree(p.projectId), /A worktree path is required/);
});

test("what a call of the Mercurial tab attaches is trusted under the project's own id", async () => {
  const seen = [];
  const trusting =
    (fn) =>
    async (id, ...args) => {
      seen.push(id);
      return fn(id, ...args);
    };
  const wrapped = trustingScoped(trusting)((id, extra) => `${id} ${extra}`);
  assert.equal(await wrapped('hg:p1', 'x'), 'hg:p1 x');
  assert.equal(await wrapped('p2', 'y'), 'p2 y');
  assert.deepEqual(seen, ['p1', 'p2']);

  // Without Mercurial no test above has given the shares their database.
  worktreesByVcs.init({ db: { getProject: () => null } });
  const create = worktreesByVcs.creating(trusting);
  await assert.rejects(create('hg:none', null), /Project not found/);
  await assert.rejects(create('none'), /Project not found/);
  assert.deepEqual(seen.slice(2), ['none', 'none']);
});

test('detaching a share with its folder keeps one with work of its own, unless forced', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic', { attach: true });
  const detach = (opts) => p.projects.detachFolder(p.projectId, share, opts);
  fx.write(share, { 'wip.txt': 'w\n' });
  assert.deepEqual(await detach({ removeWorktree: true }), { error: 'Could not remove the worktree: it has uncommitted changes', dirty: true });
  assert.equal(exists(share), true);
  assert.equal((await detach({ removeWorktree: true, force: true })).worktreeRemoved, true);
  assert.equal(exists(share), false);
  assert.equal(exists(path.join(p.app, '.hg', 'axiboard-shares')), false);

  const clean = await p.share('clean', { attach: true });
  assert.equal((await p.projects.detachFolder(p.projectId, clean, { removeWorktree: true })).worktreeRemoved, true);
});

test("what is not a share is Git's to remove", async () => {
  const calls = [];
  const git = {
    worktreeRemove: async (...args) => {
      calls.push(args);
    },
    isDirtyWorktreeError: (err) => err === 'dirty',
    other: () => 'kept',
  };
  const aware = shareAware(git);
  await aware.worktreeRemove('/repo', '/nowhere', { force: true });
  assert.deepEqual(calls, [['/repo', '/nowhere', { force: true }]]);
  assert.equal(aware.isDirtyWorktreeError('dirty'), true);
  assert.equal(aware.isDirtyWorktreeError(new Error('x')), false);
  assert.equal(aware.other(), 'kept');
});
