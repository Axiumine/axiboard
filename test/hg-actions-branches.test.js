// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';

test('createBranch makes a bookmark, checked out when asked', { skip }, async () => {
  const dir = w.repo();
  const first = w.node(dir);
  const second = w.commit(dir, 'b');
  await w.ok(dir, 'createBranch', { name: 'low', commit: first });
  assert.equal(w.marks(dir).low, first);
  assert.equal(w.active(dir), '');
  assert.equal(w.node(dir), second);
  await w.ok(dir, 'createBranch', { name: 'here', commit: first, checkOut: true });
  assert.equal(w.node(dir), first);
  assert.equal(w.active(dir), 'here');
  await w.fails(dir, 'createBranch', { name: 'low', commit: first }, /^Branch 'low' already exists$/);
  await w.fails(dir, 'createBranch', { name: 'default', commit: first }, /^Branch 'default' already exists$/);
  // A checkout that would lose changes makes no bookmark.
  w.write(dir, 'a', 'changed');
  await w.fails(dir, 'createBranch', { name: 'other', commit: second, checkOut: true }, /uncommitted changes/);
  assert.equal(w.marks(dir).other, undefined);
  // At the commit already checked out the changes stay, as git checkout -b.
  await w.ok(dir, 'createBranch', { name: 'same', commit: first, checkOut: true });
  assert.equal(w.read(dir, 'a'), 'changed');
  assert.equal(w.active(dir), 'same');
});

test('checkout of a commit, a bookmark and a named branch refuses to lose changes', { skip }, async () => {
  const dir = w.repo();
  const first = w.node(dir);
  w.hg(dir, 'bookmark', 'main');
  w.hg(dir, 'branch', 'stable');
  const second = w.commit(dir, 'b');
  await w.ok(dir, 'checkoutCommit', { commit: first });
  assert.equal(w.node(dir), first);
  await w.ok(dir, 'checkoutBranchImmediate', { name: 'main' });
  assert.equal(w.active(dir), 'main');
  await w.ok(dir, 'checkoutCommit', { commit: first });
  await w.ok(dir, 'checkoutBranchImmediate', { name: 'stable' });
  assert.equal(w.node(dir), second);
  await w.fails(dir, 'checkoutBranchImmediate', { name: 'none' }, /^Branch 'none' does not exist$/);
  w.write(dir, 'a', 'changed');
  await w.fails(dir, 'checkoutCommit', { commit: first }, /uncommitted changes/);
  assert.equal(w.read(dir, 'a'), 'changed');
});

test('renameBranch and deleteBranch keep git\'s refusals', { skip }, async () => {
  const dir = w.repo();
  const first = w.node(dir);
  w.hg(dir, 'bookmark', 'side');
  const side = w.commit(dir, 's');
  w.hg(dir, 'update', '--quiet', first);
  w.hg(dir, 'bookmark', 'main');

  await w.fails(dir, 'renameBranch', { oldName: 'default', newName: 'x' }, /cannot rename a named branch/);
  await w.fails(dir, 'renameBranch', { oldName: 'none', newName: 'x' }, /^Branch 'none' does not exist$/);
  await w.fails(dir, 'renameBranch', { oldName: 'side', newName: 'main' }, /^Branch 'main' already exists$/);
  await w.ok(dir, 'renameBranch', { oldName: 'side', newName: 'other' });
  assert.equal(w.marks(dir).other, side);

  await w.fails(dir, 'deleteBranch', { name: 'main' }, /^Cannot delete 'main': it is the current branch$/);
  await w.fails(dir, 'deleteBranch', { name: 'none' }, /^Branch 'none' does not exist$/);
  await w.fails(dir, 'deleteBranch', { name: 'other' }, /^The branch 'other' is not fully merged\.$/);
  await w.fails(dir, 'deleteBranch', { name: 'other', forceDelete: true, deleteOnRemotes: ['nowhere'] }, /No such remote/);
  assert.equal(w.marks(dir).other, side);
  assert.deepEqual((await w.ok(dir, 'deleteBranch', { name: 'other', forceDelete: true })).deletedOnRemotes, []);
  assert.equal(w.marks(dir).other, undefined);
  assert.equal(w.node(dir, side), side, 'the commits stay');

  await w.fails(dir, 'deleteBranch', { name: 'default' }, /cannot delete a named branch/);
});

test('bookmarks are deleted on a remote, here too or only there', { skip }, async () => {
  const server = w.repo();
  for (const name of ['one', 'two', 'three']) w.hg(server, 'bookmark', '--inactive', name);
  const dir = w.clone(server);

  await w.ok(dir, 'deleteBranch', { name: 'one', deleteOnRemotes: ['default'] });
  assert.equal(w.marks(server).one, undefined);
  assert.equal(w.marks(dir).one, undefined);

  w.hg(dir, 'bookmark', '--inactive', 'mine');
  await w.fails(dir, 'deleteBranch', { name: 'mine', deleteOnRemotes: ['default'] }, /^Bookmark 'mine' does not exist on 'default'$/);

  w.hg(dir, 'bookmark', '--inactive', 'two@default');
  const gone = await w.ok(dir, 'deleteRemoteBranch', { remote: 'default', shortName: 'two' });
  assert.equal(gone.staleTrackingRefRemoved, false);
  assert.equal(w.marks(server).two, undefined);
  assert.ok(w.marks(dir).two, 'the local bookmark stays');
  assert.equal(w.marks(dir)['two@default'], undefined);

  w.hg(dir, 'bookmark', '--inactive', 'old@default');
  const stale = await w.ok(dir, 'deleteRemoteBranch', { remote: 'default', shortName: 'old' });
  assert.equal(stale.staleTrackingRefRemoved, true);
  await w.fails(dir, 'deleteRemoteBranch', { remote: 'default', shortName: 'old' }, /^Bookmark 'old' does not exist on 'default'$/);

  w.write(server, '.hg/hgrc', '[hooks]\nprepushkey = false\n');
  await w.fails(dir, 'deleteRemoteBranch', { remote: 'default', shortName: 'three' }, /^'default' refused to delete bookmark 'three'$/);
  assert.ok(w.marks(server).three);
});

test('checkoutRemoteBranch makes the branch, or fast-forwards the one of the same name', { skip }, async () => {
  const server = w.repo();
  const first = w.node(server);
  w.hg(server, 'bookmark', 'feat');
  const dir = w.clone(server);
  const second = w.commit(server, 'b');

  const made = await w.ok(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'feat', name: 'work' });
  assert.equal(made.collision, false);
  assert.equal(w.active(dir), 'work');
  assert.equal(w.node(dir), second);
  assert.equal(w.marks(dir).feat, first, 'no other bookmark moved');

  const again = await w.ok(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'feat' });
  assert.equal(again.collision, true);
  assert.equal(w.node(dir), second);
  assert.equal(w.marks(dir).feat, second);
  assert.equal(w.active(dir), 'feat');
  // The same again: already there.
  await w.ok(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'feat', name: 'feat' });

  w.commit(dir, 'local');
  w.commit(server, 'remote');
  await w.fails(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'feat' }, /^Not possible to fast-forward, aborting\.$/);
  await w.fails(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'none' }, /^'none' does not exist on 'default'$/);
  await w.fails(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'feat', name: 'a:b' }, /not a valid reference name/);
  // A named branch of the remote.
  const named = await w.ok(dir, 'checkoutRemoteBranch', { remote: 'default', shortName: 'default', name: 'tracking' });
  assert.equal(named.name, 'tracking');
});
