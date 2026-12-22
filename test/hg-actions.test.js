// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';

test('the table has every id of git, and nothing runs for another', { skip }, async () => {
  const git = require(srcPaths.file('git-actions'));
  const dir = w.folder('empty');
  require('fs').mkdirSync(dir);
  for (const id of Object.keys(git.ACTIONS)) {
    const result = await w.runHgAction(dir, id);
    assert.doesNotMatch(String(result.error), /Unknown git graph action/, id);
  }
  await w.fails(dir, 'constructor', {}, /^Unknown git graph action: constructor$/);
  await w.fails(dir, 'nope', {}, /^Unknown git graph action: nope$/);
});

test('one action per repository at a time; a cancel and a time limit end it', { skip }, async () => {
  const dir = w.repo();
  const commit = w.node(dir);
  const first = w.runHgAction(dir, 'checkoutCommit', { commit });
  assert.deepEqual(await w.runHgAction(dir, 'checkoutCommit', { commit }), { error: 'An operation is already running for this repository' });
  assert.deepEqual(w.cancelHgAction(dir, 'merge'), { ok: true, cancelled: false });
  assert.deepEqual(w.cancelHgAction(dir, 'checkoutCommit'), { ok: true, cancelled: true });
  assert.deepEqual(await first, { error: 'git-graph: "checkoutCommit" was cancelled' });
  const second = w.runHgAction(dir, 'checkoutCommit', { commit });
  w.cancelHgAction(dir);
  assert.deepEqual(await second, { error: 'git-graph: "checkoutCommit" was cancelled' });
  assert.deepEqual(w.cancelHgAction(dir), { ok: true, cancelled: false });

  for (const id of ['checkoutCommit', 'commitStaged', 'fetchAllRemotes']) {
    const result = await w.runHgAction(dir, id, { commit, message: 'm' }, { timeoutMs: 0 });
    assert.deepEqual(result, { error: `git-graph: "${id}" timed out` });
  }
});

test('page values are refused with the messages of git', { skip }, async () => {
  const dir = w.repo();
  const bad = [
    ['checkoutCommit', {}, /^hash: a value is required$/],
    ['checkoutCommit', { commit: 'a\0b' }, /^hash: must not contain a NUL byte$/],
    ['checkoutCommit', { commit: '-r' }, /^hash: must not start with '-'$/],
    ['checkoutCommit', { commit: 'a\nb' }, /is not a valid reference name/],
    ['checkoutCommit', { commit: 'all()' }, /^hash: 'all\(\)' is not a valid commit hash$/],
    ['checkoutCommit', { commit: 'deadbeef' }, /^unknown revision 'deadbeef'$/],
    ['checkoutCommit', { commit: 'ffffffff' }, /^unknown revision/],
    ['checkoutCommit', { commit: '00000000' }, /^unknown revision/],
    ['fetchRemote', { remote: 'a/b' }, /^remote: 'a\/b' is not a valid remote name$/],
    ['fetchRemote', { remote: '..' }, /^No such remote: '\.\.'$/],
    ['stashDrop', { stashRef: '../x' }, /^stash-ref: '\.\.\/x' is not a valid stash reference$/],
    ['createBranch', { name: 'a:b' }, /^'a:b' is not a valid reference name$/],
    ['createBranch', { name: ' x' }, /is not a valid reference name/],
    ['createBranch', { name: '12' }, /is not a valid reference name/],
    ['createBranch', { name: 'tip' }, /is not a valid reference name/],
  ];
  for (const [id, params, expected] of bad) await w.fails(dir, id, params, expected);
});

test('an error never carries the password of an address', { skip }, async () => {
  // A made-up password on a reserved domain, to prove that it is masked.
  // secretlint-disable-next-line @secretlint/secretlint-rule-basicauth
  await w.fails(w.repo(), 'checkoutBranchImmediate', { name: 'https://user:secret@example.com' }, /^Branch 'https:\/\/user:\*\*\*@example\.com' does not exist$/);
});
