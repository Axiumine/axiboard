// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';

const shelves = (dir) => w.hg(dir, '--config=extensions.shelve=', 'shelve', '--list', '--quiet').split('\n').filter(Boolean);
const tags = (dir) =>
  w
    .hg(dir, 'tags', '--quiet')
    .split('\n')
    .filter((tag) => tag !== 'tip');

test('stashPush shelves changes, deleted and, when asked, untracked files', { skip }, async () => {
  const dir = w.repo();
  w.commit(dir, 'b');
  await w.ok(dir, 'stashPush', {});
  w.write(dir, 'a', 'changed');
  require('fs').unlinkSync(`${dir}/b`);
  w.write(dir, 'loose', 'x');
  await w.ok(dir, 'stashPush', { message: 'work' });
  assert.equal(w.status(dir), '? loose');
  assert.deepEqual(shelves(dir), ['default']);
  await w.ok(dir, 'stashPush', { includeUntracked: true });
  assert.equal(w.status(dir), '');
  assert.equal(shelves(dir).length, 2);
});

test('stashApply keeps the shelve, stashPop and stashDrop take it away', { skip }, async () => {
  const dir = w.repo();
  w.write(dir, 'a', 'changed');
  await w.ok(dir, 'stashPush', {});
  await w.fails(dir, 'stashApply', { stashRef: 'default', reinstateIndex: true }, /Mercurial has no index/);
  await w.ok(dir, 'stashApply', { stashRef: 'default' });
  assert.equal(w.read(dir, 'a'), 'changed');
  assert.deepEqual(shelves(dir), ['default']);
  w.hg(dir, 'update', '--quiet', '--clean', '.');
  await w.ok(dir, 'stashPop', { stashRef: 'default' });
  assert.equal(w.read(dir, 'a'), 'changed');
  assert.deepEqual(shelves(dir), []);
  await w.ok(dir, 'stashPush', {});
  assert.deepEqual(await w.ok(dir, 'stashDrop', { stashRef: 'default' }), { ok: true, stashRef: 'default' });
  assert.deepEqual(shelves(dir), []);
  await w.fails(dir, 'stashDrop', { stashRef: 'default' }, /not found/);
  await w.fails(dir, 'stashPop', { stashRef: 'default' }, /not found/);
});

test('stashCreateBranch applies the shelve on the commit it was made on', { skip }, async () => {
  const dir = w.repo();
  const base = w.node(dir);
  w.write(dir, 'a', 'changed');
  await w.ok(dir, 'stashPush', {});
  w.commit(dir, 'b');
  w.hg(dir, 'bookmark', 'main');
  await w.fails(dir, 'stashCreateBranch', { name: 'main', stashRef: 'default' }, /^Branch 'main' already exists$/);
  await w.fails(dir, 'stashCreateBranch', { name: 'new', stashRef: 'none' }, /^shelved change 'none' not found$/);
  await w.ok(dir, 'stashCreateBranch', { name: 'new', stashRef: 'default' });
  assert.equal(w.node(dir), base);
  assert.equal(w.active(dir), 'new');
  assert.equal(w.read(dir, 'a'), 'changed');
  assert.deepEqual(shelves(dir), []);
});

test('addTag commits a tag, or keeps a lightweight one local', { skip }, async () => {
  const dir = w.repo();
  const commit = w.node(dir);
  await w.fails(dir, 'addTag', { name: 'v1', commit }, /^An annotated tag requires a message$/);
  await w.ok(dir, 'addTag', { name: 'v1', commit, message: 'first' });
  assert.equal(w.node(dir, 'v1'), commit);
  assert.equal(w.hg(dir, 'log', '--rev=.', '--template={desc}'), 'first');
  await w.fails(dir, 'addTag', { name: 'v1', commit, message: 'again' }, /^Tag 'v1' already exists$/);
  await w.fails(dir, 'addTag', { name: 'l', commit, type: 'lightweight', pushToRemotes: ['default'] }, /No such remote/);
  w.write(dir, '.hg/hgrc', '[paths]\ndefault = ../nowhere\n');
  await w.fails(dir, 'addTag', { name: 'l', commit, type: 'lightweight', pushToRemotes: ['default'] }, /cannot push a lightweight tag/);
  await w.ok(dir, 'addTag', { name: 'l', commit, type: 'lightweight' });
  assert.deepEqual(tags(dir), ['v1', 'l']);
  await w.fails(dir, 'pushTag', { tagName: 'l' }, /it is a local tag/);
  await w.fails(dir, 'pushTag', { tagName: 'none' }, /^Tag 'none' does not exist$/);
  await w.fails(dir, 'deleteTag', { name: 'l', deleteOnRemotes: ['default'] }, /it is a local tag/);
  assert.deepEqual((await w.ok(dir, 'deleteTag', { name: 'l' })).deletedOnRemotes, []);
  await w.ok(dir, 'deleteTag', { name: 'v1' });
  assert.deepEqual(tags(dir), []);
});

test('a tag is pushed and deleted on a remote without publishing other work', { skip }, async () => {
  const server = w.repo();
  const dir = w.clone(server);
  const base = w.node(dir);
  const pushed = await w.ok(dir, 'addTag', { name: 'v1', commit: base, message: 'v1', pushToRemotes: ['default'] });
  assert.deepEqual(pushed.pushedTo, ['default']);
  assert.deepEqual(tags(server), ['v1']);
  // Again: nothing to push.
  assert.deepEqual((await w.ok(dir, 'pushTag', { tagName: 'v1' })).pushed, ['default']);
  await w.ok(dir, 'deleteTag', { name: 'v1', deleteOnRemotes: ['default'] });
  assert.deepEqual(tags(server), []);

  w.hg(dir, 'update', '--quiet');
  w.commit(dir, 'unpublished');
  await w.ok(dir, 'addTag', { name: 'v2', commit: base, message: 'v2' });
  await w.fails(dir, 'pushTag', { tagName: 'v2', remotes: ['default'] }, /would also publish 1 other commit/);
  w.hg(dir, 'tag', '--remove', 'v2');
  w.hg(dir, 'tag', '--rev', base, '-m', 'v3', 'v3');
  await w.fails(dir, 'deleteTag', { name: 'v3', deleteOnRemotes: ['default'] }, /would also publish 1 other commit/);
  assert.deepEqual(tags(dir), ['v3'], 'nothing was removed');
});

test('pushTag picks the first remote without a default, and says when there is none', { skip }, async () => {
  const server = w.repo();
  const dir = w.repo();
  w.hg(dir, 'update', '--quiet', 'null');
  w.hg(dir, 'pull', '--quiet', '--force', server);
  w.hg(dir, 'update', '--quiet', w.node(server));
  w.hg(dir, 'tag', '-m', 't', 't');
  await w.fails(dir, 'pushTag', { tagName: 't' }, /^This repository has no remote to push the tag to$/);
  w.write(dir, '.hg/hgrc', `[paths]\nupstream = ${server}\n`);
  assert.deepEqual((await w.ok(dir, 'pushTag', { tagName: 't' })).pushed, ['upstream']);
  assert.deepEqual(tags(server), ['t']);
  // A tag whose line only a merge commit wrote.
  const tip = w.node(dir);
  w.hg(dir, 'update', '--quiet', w.node(server, '0'));
  w.commit(dir, 'side');
  w.hg(dir, 'merge', '--quiet', tip);
  w.write(dir, '.hgtags', `${w.read(dir, '.hgtags')}${tip} ghost\n`);
  w.hg(dir, 'commit', '-m', 'merge');
  await w.fails(dir, 'pushTag', { tagName: 'ghost' }, /was not found in \.hgtags/);
});
