// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What keeps the merge queue from landing otherwise than it says: a set-up shared by projects, a .mq.toml of the
// repository, the branch landed on, the files git ignores and the hooks of the user (src/main/merge-queue).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');

const { ownGitConfig, git, makeRepo, commit, worktree, memoryStore, fakeProgram } = require('../testing/merge-queue-repo');
ownGitConfig();

const { runGit } = require('../src/main/factory/git-run');
const { activate, deactivate } = require('../src/main/merge-queue/switching');
const { readSettings, saveSettings } = require('../src/main/merge-queue/settings');
const { queueConfigOf } = require('../src/main/merge-queue/own-config');
const { installGuards } = require('../src/main/merge-queue/guards');
const { repositoryOf } = require('../src/main/merge-queue/repositories');
const { syncRoot } = require('../src/main/merge-queue/root-sync');
const { mergeTarget } = require('../src/main/merge-queue/worktree-git');

const PACKAGE = { 'package.json': JSON.stringify({ scripts: { test: 'node check.js' } }) };
const read = (file) => (fs.existsSync(file) ? fs.readFileSync(file, 'utf8') : null);
const config = (repo) => path.join(repo.root, '.mq.toml');
const hook = (repo, name) => path.join(repo.root, '.git', 'hooks', name);

function deps(projects, extra = {}) {
  return { store: memoryStore(), git: runGit, run: fakeProgram(), program: () => 'git-mq', projects: () => projects, checkCommand: () => '', platform: 'linux', ...extra };
}
const two = (repo) => [
  { id: 'a', folders: [repo.root] },
  { id: 'b', folders: [repo.root] },
];
const choiceOf = (on, id) => {
  const { landing, strategy } = readSettings(on.store, id);
  return [landing, strategy];
};

/** A repository whose origin has `branch` as its default, and no origin/HEAD here. */
function headless(branch) {
  const repo = makeRepo(PACKAGE);
  if (branch !== 'main') {
    git(repo.root, 'push', '--quiet', 'origin', `main:${branch}`);
    git(repo.origin, 'symbolic-ref', 'HEAD', `refs/heads/${branch}`);
    git(repo.origin, 'branch', '--quiet', '-D', 'main');
    git(repo.root, 'fetch', '--quiet', '--prune');
  }
  git(repo.root, 'remote', 'set-head', 'origin', '--delete');
  return repo;
}

test('projects of one repository have one choice, and the file says it', async () => {
  const repo = makeRepo(PACKAGE);
  const on = deps(two(repo));
  await activate(on, 'a', { landing: 'direct' });
  assert.deepEqual((await activate(on, 'b', { landing: 'approve' })).warnings, []);
  assert.match(read(config(repo)), /push_policy = "approve"/);
  assert.deepEqual(
    [choiceOf(on, 'a'), choiceOf(on, 'b')],
    [
      ['approve', 'merge'],
      ['approve', 'merge'],
    ],
  );

  assert.deepEqual((await activate(on, 'a', { landing: 'direct' })).warnings, []);
  assert.match(read(config(repo)), /push_policy = "auto"/);
  assert.deepEqual(
    [choiceOf(on, 'a'), choiceOf(on, 'b')],
    [
      ['direct', 'merge'],
      ['direct', 'merge'],
    ],
  );

  // A choice that is left out is the one the others have.
  await activate(on, 'a', { landing: 'approve', strategy: 'cherry-pick' });
  await activate(on, 'b');
  assert.deepEqual(choiceOf(on, 'b'), ['approve', 'cherry-pick']);
  assert.match(read(config(repo)), /strategy = "cherry-pick"\npush_policy = "approve"/);

  // One that has no record of what was written learns of the file too.
  saveSettings(on.store, 'b', { ...readSettings(on.store, 'b'), written: null });
  await activate(on, 'a', { landing: 'direct' });
  assert.match(readSettings(on.store, 'b').written.config, /push_policy = "auto"/);

  await deactivate(on, 'b');
  await deactivate(on, 'a');
  assert.equal(read(config(repo)), null);
});

test('a file git ignores already is shared without a line in info/exclude', async () => {
  const repo = makeRepo({ ...PACKAGE, '.gitignore': '.mq.toml\n' });
  const on = deps(two(repo));
  await activate(on, 'a');
  await activate(on, 'b', { landing: 'approve' });
  assert.equal(readSettings(on.store, 'a').written.exclude, false);
});

test('a .mq.toml of the repository that lands otherwise refuses the choice', async () => {
  const repo = makeRepo(PACKAGE);
  fs.writeFileSync(config(repo), '[queue]\npush_policy = "auto"\n');
  const on = deps(two(repo));
  const refusal = await activate(on, 'a', { landing: 'approve' });
  assert.match(refusal.error, /push_policy "auto".*not.*approv/);
  assert.equal(readSettings(on.store, 'a').enabled, false);
  assert.equal(read(hook(repo, 'pre-push')), null);

  // Nothing goes to origin for a file that does not land on the integration branch.
  assert.match((await activate(on, 'a', { landing: 'integration' })).error, /target_branch/);
  assert.equal(git(repo.origin, 'branch', '--list', 'merge-queue'), '');

  fs.writeFileSync(config(repo), '[queue]\npush_policy = "approve"\n');
  assert.match((await activate(on, 'a', { landing: 'direct' })).error, /push_policy "approve"/);
  fs.writeFileSync(config(repo), '[queue]\ntarget_branch = "release"\n');
  assert.match((await activate(on, 'a')).error, /target_branch "release"/);

  fs.writeFileSync(config(repo), 'queue.push_policy = "approve" # ours\n[queue]\nstrategy = \'merge\'\ntarget_branch = "main"\n');
  assert.equal((await activate(on, 'a', { landing: 'approve', strategy: 'cherry-pick' })).ok, true);
  assert.deepEqual(choiceOf(on, 'a'), ['approve', 'merge']);
});

test('projects that share a .mq.toml of the repository have the choice it allows', async () => {
  const repo = makeRepo(PACKAGE);
  fs.writeFileSync(config(repo), '[queue]\npush_policy = "approve"\n');
  const on = deps(two(repo));
  await activate(on, 'a', { landing: 'approve' });
  assert.equal((await activate(on, 'b')).ok, true);
  assert.deepEqual(
    [choiceOf(on, 'a'), choiceOf(on, 'b')],
    [
      ['approve', 'cherry-pick'],
      ['approve', 'cherry-pick'],
    ],
  );
  assert.equal(readSettings(on.store, 'a').written.config, null);
});

test('the file committed on the target counts before the one of the main folder', async () => {
  const repo = makeRepo({ ...PACKAGE, '.mq.toml': '[queue]\npush_policy = "auto"\n' });
  fs.writeFileSync(config(repo), '[queue]\npush_policy = "approve"\n');
  assert.match((await activate(deps(two(repo)), 'a', { landing: 'approve' })).error, /push_policy "auto"/);
});

test('the branch written is the default one of origin, never the one that is checked out', async () => {
  const repo = headless('develop');
  git(repo.root, 'checkout', '--quiet', '-b', 'feature/mine');
  const on = deps(two(repo));
  assert.equal((await activate(on, 'a')).ok, true);
  assert.match(read(config(repo)), /target_branch = "develop"/);
  assert.equal(readSettings(on.store, 'a').target, 'develop');
  await deactivate(on, 'a');

  // A file of the repository that leaves the program to find the branch would find the one checked out.
  fs.writeFileSync(config(repo), '[queue]\npush_policy = "auto"\n');
  assert.match((await activate(on, 'a')).error, /target_branch "auto"/);
  assert.equal((await activate(deps(two(headless('main'))), 'a')).ok, true);
  for (const branch of ['main', 'master']) {
    const found = headless(branch);
    fs.writeFileSync(config(found), '[queue]\n');
    assert.equal((await activate(deps(two(found)), 'a')).ok, true, branch);
  }
});

test('without a default branch of origin the queue is not turned on', async () => {
  const repo = headless('main');
  git(repo.origin, 'symbolic-ref', 'HEAD', 'refs/heads/nowhere');
  assert.match((await activate(deps(two(repo)), 'a')).error, /default branch of origin is not known/);
  assert.equal(read(config(repo)), null);
});

test("only the queue table of a .mq.toml is read, with the program's defaults", () => {
  assert.deepEqual(queueConfigOf(''), { pushPolicy: 'auto', target: 'auto', strategy: 'cherry-pick' });
  const text = '[other]\npush_policy = "approve"\n [ queue ] # q\n  push_policy="approve"\ntarget_branch = \'x\'\n[[gates]]\ntarget_branch = "y"\n';
  assert.deepEqual(queueConfigOf(text), { pushPolicy: 'approve', target: 'x', strategy: 'cherry-pick' });
});

test('a landing does not write over a file git ignores', async () => {
  const repo = makeRepo({ ...PACKAGE, '.gitignore': '.env\n' });
  const tree = worktree(repo, 's');
  fs.writeFileSync(path.join(tree, '.env'), 'FROM-COMMIT');
  git(tree, 'add', '--force', '.env');
  commit(tree, {}, 'env');
  git(tree, 'push', '--quiet', 'origin', 'HEAD:main');
  fs.writeFileSync(path.join(repo.root, '.env'), 'MY-SECRET');
  const state = await syncRoot(runGit, repo.root, 'main');
  assert.equal(state.state, 'dirty');
  assert.match(state.message, /\.env/);
  assert.equal(read(path.join(repo.root, '.env')), 'MY-SECRET');

  // A worktree that is brought up with a true merge keeps its file too.
  const other = worktree(repo, 'o');
  commit(other, { b: 'b' });
  fs.writeFileSync(path.join(other, '.env'), 'MINE');
  await assert.rejects(mergeTarget(runGit, other, 'origin', 'main'), { code: 'dirty', files: ['.env'] });
  assert.equal(read(path.join(other, '.env')), 'MINE');
  fs.unlinkSync(path.join(other, '.env'));
  assert.equal((await mergeTarget(runGit, other, 'origin', 'main')).behindBefore, 1);
});

test("a hook of the program that the user edited keeps its lines, and stays the user's", async () => {
  const repo = makeRepo(PACKAGE);
  const found = await repositoryOf(runGit, repo.root);
  await fakeProgram()(['hook', 'install'], { cwd: repo.root });
  fs.appendFileSync(hook(repo, 'pre-commit'), 'echo my-own-step\n');
  const mine = read(hook(repo, 'pre-commit'));
  fs.unlinkSync(hook(repo, 'pre-push'));
  const { hooks } = await installGuards({ git: runGit, run: fakeProgram(), program: () => null }, found);
  assert.equal(read(hook(repo, 'pre-commit')), mine);
  assert.deepEqual(Object.keys(hooks), ['pre-push']);
});
