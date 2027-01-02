// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';
const { hgChoose } = require(srcPaths.file('hg-status'));

/** A server with the bookmark `main` on one commit, and a clone of it on that bookmark. */
function pair() {
  const server = w.repo();
  w.hg(server, 'bookmark', 'main');
  const dir = w.clone(server);
  w.hg(dir, 'update', '--quiet', 'main');
  return { server, dir, base: w.node(dir) };
}

test('pushBranch pushes a bookmark or a named branch, and reports its progress', { skip }, async () => {
  const { server, dir } = pair();
  const mine = w.commit(dir, 'mine');
  const lines = [];
  const pushed = await w.ok(dir, 'pushBranch', { branch: 'main', setUpstream: true }, { onProgress: (line) => lines.push(line) });
  assert.deepEqual(pushed.pushed, ['default']);
  assert.equal(w.marks(server).main, mine);
  assert.ok(
    lines.some((line) => line.startsWith('pushing to ')),
    lines.join('\n'),
  );
  // Nothing to push is no error.
  await w.ok(dir, 'pushBranch', { branch: 'main', remotes: ['default'] });

  w.hg(dir, 'branch', 'feature');
  w.commit(dir, 'f');
  await w.ok(dir, 'pushBranch', { branch: 'feature' });
  assert.equal(w.node(server, 'feature'), w.node(dir));
  await w.fails(dir, 'pushBranch', { branch: 'none' }, /^Branch 'none' does not exist$/);
  await w.fails(dir, 'pushBranch', { branch: 'main', force: 'lease' }, /cannot force with a lease/);
  await w.fails(dir, 'pushBranch', { branch: 'main', remotes: ['other'] }, /^No such remote: 'other'$/);
});

test('pushBranch never rewinds or forks a remote bookmark unless forced', { skip }, async () => {
  const { server, dir, base } = pair();
  const theirs = w.commit(server, 'theirs');
  await w.fails(dir, 'pushBranch', { branch: 'main' }, /^Updates were rejected: 'main' on 'default' has commits that yours does not/);
  assert.equal(w.marks(server).main, theirs);
  w.hg(dir, 'pull', '--quiet');
  w.hg(dir, 'bookmark', '--force', '--rev', base, 'main');
  await w.fails(dir, 'pushBranch', { branch: 'main' }, /Updates were rejected/);
  await w.ok(dir, 'pushBranch', { branch: 'main', force: 'force' });
  assert.equal(w.marks(server).main, base);
  w.write(server, '.hg/hgrc', '[hooks]\npretxnchangegroup = false\n');
  w.hg(dir, 'update', '--quiet', 'main');
  w.commit(dir, 'mine');
  await w.fails(dir, 'pushBranch', { branch: 'main', force: 'force' }, /pretxnchangegroup hook/);
});

test("a fetch keeps the checked-out bookmark in place, and remembers the remote's", { skip }, async () => {
  const { server, dir, base } = pair();
  const theirs = w.commit(server, 'theirs');
  assert.deepEqual(await w.ok(dir, 'fetchRemote', { remote: 'default', prune: true }), { ok: true, remote: 'default' });
  assert.equal(w.node(dir, theirs), theirs);
  assert.equal(w.node(dir), base);
  assert.equal(w.marks(dir).main, base);
  assert.equal(w.active(dir), 'main');
  assert.equal(w.marks(dir)['main@default'], theirs);

  // Without an active bookmark, and with more than one remote (default-push is not one to fetch).
  w.hg(dir, 'update', '--quiet', 'null');
  const next = w.commit(server, 'next');
  w.write(dir, '.hg/hgrc', `[paths]\ndefault = ${server}\ndefault-push = /nowhere\nsecond = ${server}\n`);
  await w.ok(dir, 'fetchAllRemotes', { prune: false });
  assert.equal(w.node(dir, next), next);
  w.write(dir, '.hg/hgrc', '[paths]\ndefault = /nowhere\n');
  await w.fails(dir, 'fetchAllRemotes', {}, /repository \/nowhere not found|does not exist|no repository/i);
  await w.fails(dir, 'fetchRemote', { remote: 'gone' }, /^No such remote: 'gone'$/);
});

test('fetchIntoLocalBranch moves only that bookmark, forward unless forced', { skip }, async () => {
  const { server, dir, base } = pair();
  const theirs = w.commit(server, 'theirs');
  const params = { remote: 'default', shortName: 'main', localName: 'copy' };
  await w.fails(dir, 'fetchIntoLocalBranch', { ...params, localName: 'main' }, /it is the current branch/);
  await w.ok(dir, 'fetchIntoLocalBranch', params);
  assert.equal(w.marks(dir).copy, theirs);
  assert.equal(w.marks(dir).main, base);
  await w.fails(dir, 'fetchIntoLocalBranch', { ...params, localName: '12' }, /not a valid reference name/);

  w.hg(dir, 'update', '--quiet', 'copy');
  const mine = w.commit(dir, 'mine');
  w.hg(dir, 'update', '--quiet', 'main');
  await w.fails(dir, 'fetchIntoLocalBranch', params, /^Rejected \(non-fast-forward\)/);
  assert.equal(w.marks(dir).copy, mine);
  await w.ok(dir, 'fetchIntoLocalBranch', { ...params, forceFetch: true });
  assert.equal(w.marks(dir).copy, theirs);
  await w.ok(dir, 'fetchIntoLocalBranch', params);
});

test('pullCurrentBranch fast-forwards the current bookmark, and merges nothing on its own', { skip }, async () => {
  const { server, dir } = pair();
  await w.ok(dir, 'pullCurrentBranch', {});
  const theirs = w.commit(server, 'theirs');
  const pulled = await w.ok(dir, 'pullCurrentBranch', { expectedBranch: 'main' });
  assert.deepEqual([pulled.branch, pulled.upstream], ['main', 'default/main']);
  assert.equal(w.node(dir), theirs);
  assert.equal(w.marks(dir).main, theirs);
  assert.equal(w.active(dir), 'main');
  assert.equal(w.marks(dir)['main@default'], undefined);

  w.commit(dir, 'mine');
  // Ahead: already up to date.
  await w.ok(dir, 'pullCurrentBranch', {});
  w.commit(server, 'other');
  await w.fails(dir, 'pullCurrentBranch', {}, /^Nothing was merged: 'main' and 'default' have diverged/);
  await w.fails(dir, 'pullCurrentBranch', { expectedBranch: 'side' }, /the checked-out branch is now 'main'/);
});

test('pullCurrentBranch follows a named branch, and says when there is no upstream', { skip }, async () => {
  const server = w.repo();
  const dir = w.clone(server);
  const theirs = w.commit(server, 'theirs');
  await w.ok(dir, 'pullCurrentBranch', {});
  assert.equal(w.node(dir), theirs);
  w.hg(dir, 'branch', 'local-only');
  await w.fails(dir, 'pullCurrentBranch', {}, /^Nothing was pulled: 'local-only' has no upstream branch\.$/);
  w.hg(dir, 'bookmark', 'unshared');
  await w.fails(dir, 'pullCurrentBranch', {}, /^Nothing was pulled: 'unshared' has no upstream branch\.$/);
  await w.fails(w.repo(), 'pullCurrentBranch', {}, /^Nothing was pulled: 'default' has no upstream branch\.$/);
});

test('a hook that stops a push or a commit, and writes to standard output, is heard', { skip: skip || (process.platform === 'win32' && 'the hooks are shell commands') }, async () => {
  const { server, dir, base } = pair();
  w.commit(dir, 'mine');
  w.write(dir, '.hg/hgrc', `${w.read(dir, '.hg/hgrc')}\n[hooks]\npre-push = echo "the checks say no"; exit 1\nprecommit = echo "the files say no"; exit 1\n`);
  await w.fails(dir, 'pushBranch', { branch: 'main' }, /^the checks say no\n[\s\S]*pre-push hook exited with status 1$/);
  assert.equal(w.marks(server).main, base);
  w.write(dir, 'mine', 'changed');
  hgChoose(dir, ['mine'], true);
  await w.fails(dir, 'commitStaged', { message: 'm' }, /^the files say no\n[\s\S]*precommit hook exited with status 1$/);
});
