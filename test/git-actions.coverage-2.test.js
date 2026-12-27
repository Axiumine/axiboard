// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// git-actions.ts: the options of the actions that test/git-actions.test.js leaves out (a pick that is not committed, a revert
// of a merge, stashes with their index, pushes, fetches and pulls with their flags, the remotes and the identity of the
// whole user), each against real repositories and bare remotes in temporary folders.
const srcPaths = require('../testing/paths');
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const os = require('os');
const path = require('path');

const git = require(srcPaths.file('git'));
const actions = require(srcPaths.file('git-actions'));

const dirs = [];
afterEach(() => {
  for (const dir of dirs.splice(0)) fs.rmSync(dir, { recursive: true, force: true });
});

const run = (actionId, dir, params) => actions.ACTIONS[actionId].run(dir, params || {}, {});
const head = (repo) => git.run(['rev-parse', 'HEAD'], repo);

function tmp() {
  const dir = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'axiboard-gitactions-cov2-')));
  dirs.push(dir);
  return dir;
}

async function configure(repo) {
  await git.run(['config', 'user.email', 'test@example.com'], repo);
  await git.run(['config', 'user.name', 'Test'], repo);
  await git.run(['config', 'commit.gpgsign', 'false'], repo);
  await git.run(['config', 'tag.gpgsign', 'false'], repo);
  await git.run(['config', 'core.hooksPath', path.join(repo, '.git', 'hooks')], repo);
}

async function commitFile(repo, name, text) {
  fs.writeFileSync(path.join(repo, name), text);
  await git.run(['add', name], repo);
  await git.run(['commit', '-q', '-m', `add ${name}`], repo);
  return head(repo);
}

async function makeRepo() {
  const repo = tmp();
  await git.run(['init', '-q', '-b', 'main'], repo);
  await configure(repo);
  await commitFile(repo, 'README.md', '# hello\n');
  return repo;
}

/** A bare repository, added to `repo` as the remote `name`. */
async function addBare(repo, name) {
  const bare = tmp();
  await git.run(['init', '-q', '--bare', '-b', 'main'], bare);
  await git.run(['remote', 'add', name, bare], repo);
  return bare;
}

/** `repo` with a topic branch of one commit, then back on main; the topic's commit is returned. */
async function withTopic(repo) {
  await git.run(['checkout', '-q', '-b', 'topic'], repo);
  const commit = await commitFile(repo, 't.txt', 't\n');
  await git.run(['checkout', '-q', 'main'], repo);
  return commit;
}

test('a cherry-pick that is not committed records where it came from, and takes no parent number for an ordinary commit', async () => {
  const repo = await makeRepo();
  const pick = await withTopic(repo);
  const before = await head(repo);
  await assert.rejects(run('cherryPick', repo, { commit: pick, parent: 1 }), /Only a merge commit takes a parent number/);
  assert.deepEqual(await run('cherryPick', repo, { commit: pick, noCommit: true, recordOrigin: true }), { commit: pick });
  assert.equal(await head(repo), before);
  assert.equal(await git.run(['diff', '--cached', '--name-only'], repo), 't.txt');
});

test('a merge is reverted against the parent that is named, and only a merge takes one', async () => {
  const repo = await makeRepo();
  await withTopic(repo);
  await commitFile(repo, 'm.txt', 'm\n');
  await git.run(['merge', '-q', '--no-ff', '-m', 'merge topic', 'topic'], repo);
  const merge = await head(repo);
  await assert.rejects(run('revert', repo, { commit: merge }), /pick which parent to revert against/);
  await assert.rejects(run('revert', repo, { commit: await git.run(['rev-parse', 'HEAD^1'], repo), parent: 1 }), /Only a merge commit takes a parent number/);
  assert.deepEqual(await run('revert', repo, { commit: merge, parent: 1 }), { commit: merge });
  assert.equal(await git.run(['log', '-1', '--format=%s'], repo), 'Revert "merge topic"');
  assert.equal(fs.existsSync(path.join(repo, 't.txt')), false);
});

test('a merge that is not committed leaves the merge to finish, and a reset of what is uncommitted is soft never', async () => {
  const repo = await makeRepo();
  await withTopic(repo);
  await commitFile(repo, 'm.txt', 'm\n');
  await run('merge', repo, { ref: 'topic', refType: 'branch', noCommit: true });
  assert.match(await git.run(['rev-parse', '-q', '--verify', 'MERGE_HEAD'], repo), /^[0-9a-f]{40}$/);
  await assert.rejects(run('resetUncommitted', repo, { mode: 'soft' }), /Invalid reset mode 'soft'/);
});

test('a stash takes the untracked files when asked, and is applied and popped with the index it had', async () => {
  const repo = await makeRepo();
  fs.writeFileSync(path.join(repo, 's.txt'), 'staged\n');
  await git.run(['add', 's.txt'], repo);
  fs.writeFileSync(path.join(repo, 'u.txt'), 'untracked\n');
  await run('stashPush', repo, { includeUntracked: true, message: 'both' });
  assert.equal(fs.existsSync(path.join(repo, 'u.txt')), false);
  await run('stashApply', repo, { stashRef: 'stash@{0}', reinstateIndex: true });
  assert.equal(await git.run(['diff', '--cached', '--name-only'], repo), 's.txt');
  assert.equal(fs.existsSync(path.join(repo, 'u.txt')), true);
  await git.run(['reset', '-q', '--hard'], repo);
  await git.run(['clean', '-fdq'], repo);
  await run('stashPop', repo, { stashRef: 'stash@{0}', reinstateIndex: true });
  assert.equal(await git.run(['diff', '--cached', '--name-only'], repo), 's.txt');
  assert.equal(await git.run(['stash', 'list'], repo), '');
  await assert.rejects(run('stashCreateBranch', repo, { name: 'main', stashRef: 'stash@{0}' }), /Branch 'main' already exists/);
});

test('a branch is pushed to the remotes that are named, a tag to origin, else to the only remote, and a tag goes from them again', async () => {
  const repo = await makeRepo();
  const zeta = await addBare(repo, 'zeta');
  await git.run(['tag', 'v1'], repo);
  await assert.rejects(run('pushTag', tmp(), { tagName: 'v1' }), /no remote to push the tag to/);
  assert.deepEqual(await run('pushBranch', repo, { branch: 'main', remotes: ['zeta'] }), { branch: 'main', pushed: ['zeta'] });
  assert.deepEqual(await run('pushTag', repo, { tagName: 'v1' }), { tagName: 'v1', pushed: ['zeta'] });
  assert.equal(await git.run(['tag', '-l'], zeta), 'v1');
  await addBare(repo, 'alpha');
  const origin = await addBare(repo, 'origin');
  assert.deepEqual((await run('pushTag', repo, { tagName: 'v1' })).pushed, ['origin']);
  assert.equal(await git.run(['tag', '-l'], origin), 'v1');
  assert.deepEqual(await run('pushTag', repo, { tagName: 'v1', remotes: ['alpha'] }), { tagName: 'v1', pushed: ['alpha'] });
  assert.deepEqual(await run('deleteTag', repo, { name: 'v1', deleteOnRemotes: ['zeta'] }), { name: 'v1', deletedOnRemotes: ['zeta'] });
  assert.equal(await git.run(['tag', '-l'], zeta), '');
  await git.run(['tag', 'v1'], repo);
  assert.deepEqual(await run('deleteTag', repo, { name: 'v1' }), { name: 'v1', deletedOnRemotes: [] });
});

test('a branch is deleted on the remotes that are named, and a remote that is not one is no stale tracking ref to remove', async () => {
  const repo = await makeRepo();
  const zeta = await addBare(repo, 'zeta');
  await git.run(['branch', 'old'], repo);
  await git.run(['push', '-q', 'zeta', 'old'], repo);
  assert.deepEqual(await run('deleteBranch', repo, { name: 'old', deleteOnRemotes: ['zeta'] }), { name: 'old', deletedOnRemotes: ['zeta'] });
  assert.equal(await git.run(['branch', '--list', 'old'], zeta), '');
  await git.run(['branch', 'plain'], repo);
  assert.deepEqual(await run('deleteBranch', repo, { name: 'plain' }), { name: 'plain', deletedOnRemotes: [] });
  await assert.rejects(run('deleteRemoteBranch', repo, { remote: 'nowhere', shortName: 'x' }), /does not appear to be a git repository/);
});

test('a fetch prunes branches and tags when asked, and fetches a remote branch into a local one, forced when asked', async () => {
  const repo = await makeRepo();
  await addBare(repo, 'zeta');
  await git.run(['push', '-q', 'zeta', 'main:feature'], repo);
  assert.deepEqual(await run('fetchRemote', repo, { remote: 'zeta', prune: true, pruneTags: true }), { remote: 'zeta' });
  assert.deepEqual(await run('fetchAllRemotes', repo, { prune: true, pruneTags: true }), {});
  const fetched = { remote: 'zeta', shortName: 'feature', localName: 'copy' };
  assert.deepEqual(await run('fetchIntoLocalBranch', repo, { ...fetched, forceFetch: true }), fetched);
  assert.equal(await git.run(['rev-parse', 'copy'], repo), await head(repo));
});

test('a branch is pulled with a merge commit, or squashed into the index, when asked', async () => {
  const repo = await makeRepo();
  const bare = await addBare(repo, 'zeta');
  await git.run(['push', '-q', 'zeta', 'main'], repo);
  const other = tmp();
  await git.run(['clone', '-q', bare, other], other);
  await configure(other);
  await commitFile(other, 'o1.txt', 'one\n');
  await git.run(['push', '-q', 'origin', 'main'], other);
  await run('pullBranch', repo, { remote: 'zeta', shortName: 'main', noFastForward: true });
  assert.equal((await git.run(['rev-list', '--parents', '-n', '1', 'HEAD'], repo)).split(' ').length, 3);
  await commitFile(other, 'o2.txt', 'two\n');
  await git.run(['push', '-q', 'origin', 'main'], other);
  const merged = await head(repo);
  await run('pullBranch', repo, { remote: 'zeta', shortName: 'main', squash: true });
  assert.equal(await head(repo), merged);
  assert.equal(await git.run(['diff', '--cached', '--name-only'], repo), 'o2.txt');
});

test('a remote is renamed without a new address, and an address that is not one is refused', async () => {
  const repo = await makeRepo();
  await addBare(repo, 'zeta');
  assert.deepEqual(await run('editRemote', repo, { oldName: 'zeta', newName: 'omega' }), { name: 'omega', url: null });
  await assert.rejects(run('editRemote', repo, { oldName: 'omega', url: 'not an address' }), /'not an address' is not a recognized remote URL/);
});

test('the identity of the whole user is set, left as it is when blank, and cleared twice', async (t) => {
  const repo = await makeRepo();
  const config = path.join(tmp(), 'gitconfig');
  const before = process.env.GIT_CONFIG_GLOBAL;
  process.env.GIT_CONFIG_GLOBAL = config;
  t.after(() => {
    if (before === undefined) delete process.env.GIT_CONFIG_GLOBAL;
    else process.env.GIT_CONFIG_GLOBAL = before;
  });
  const set = { global: true, name: 'Global Name', email: 'global@example.com' };
  assert.deepEqual(await run('setUserDetails', repo, set), { name: 'Global Name', email: 'global@example.com' });
  assert.match(fs.readFileSync(config, 'utf8'), /name = Global Name/);
  assert.deepEqual(await run('setUserDetails', repo, { global: true, name: '  ' }), {});
  assert.deepEqual(await run('setUserDetails', repo, { global: true, name: null }), { name: null });
  assert.deepEqual(await run('setUserDetails', repo, { global: true, name: null }), { name: null });
  assert.doesNotMatch(fs.readFileSync(config, 'utf8'), /name = /);
});
