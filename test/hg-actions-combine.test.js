// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const w = require('../testing/hg-actions-world');

const skip = !w.haveHg && 'hg is not installed';

/** The parents of the checked-out commit, first then second. */
const parents = (dir) =>
  w
    .hg(dir, 'log', '--rev=.', '--template={p1node} {p2node}')
    .split(' ')
    .filter((node) => !/^0+$/.test(node));
/** The parents of the working directory: two while a merge is not committed. */
const pending = (dir) => [w.node(dir, 'p1()'), w.node(dir, 'p2()')].filter(Boolean);
const subject = (dir) => w.hg(dir, 'log', '--rev=.', '--template={desc|firstline}');

/** `main` (checked out) and `side`, each one commit above `a`. */
function forked() {
  const dir = w.repo();
  const base = w.node(dir);
  w.hg(dir, 'bookmark', 'side');
  const side = w.commit(dir, 's');
  w.hg(dir, 'update', '--quiet', base);
  w.hg(dir, 'bookmark', 'main');
  const main = w.commit(dir, 'm');
  return { dir, base, side, main };
}

test('merge commits, or leaves the merge open with No Commit', { skip }, async () => {
  const { dir, side, main } = forked();
  await w.fails(dir, 'merge', { ref: 'side', refType: 'branch', squash: true }, /cannot squash/);
  await w.ok(dir, 'merge', { ref: 'side', refType: 'branch', noCommit: true });
  assert.deepEqual(pending(dir), [main, side]);
  w.hg(dir, 'update', '--quiet', '--clean', 'main');
  await w.ok(dir, 'merge', { ref: 'side', refType: 'branch' });
  assert.equal(subject(dir), "Merge branch 'side'");
  assert.equal(w.marks(dir).main, w.node(dir));
  // Already in: nothing to do.
  const merged = w.node(dir);
  await w.ok(dir, 'merge', { ref: side, refType: 'hash' });
  assert.equal(w.node(dir), merged);
});

test('merge fast-forwards, and cannot make a merge commit with a descendant', { skip }, async () => {
  const dir = w.repo();
  const base = w.node(dir);
  w.hg(dir, 'bookmark', 'main');
  const tip = w.commit(dir, 'b');
  w.hg(dir, 'tag', '--local', 't');
  w.hg(dir, 'update', '--quiet', base);
  w.hg(dir, 'bookmark', '--force', '--rev=.', 'main');
  w.hg(dir, 'update', '--quiet', 'main');
  await w.fails(dir, 'merge', { ref: 't', refType: 'tag', noFastForward: true }, /cannot make a merge commit with a descendant/);
  await w.ok(dir, 'merge', { ref: 't', refType: 'tag' });
  assert.equal(w.node(dir), tip);
  assert.equal(w.marks(dir).main, tip);
  assert.equal(w.active(dir), 'main');
  // A descendant on another named branch is merged, not moved to.
  w.hg(dir, 'branch', 'other');
  const other = w.commit(dir, 'o');
  w.hg(dir, 'update', '--quiet', tip);
  await w.ok(dir, 'merge', { ref: 'other', refType: 'branch' });
  assert.deepEqual(parents(dir), [tip, other]);
});

test('merge refuses an unknown ref, and keeps the conflicts of a merge that has them', { skip }, async () => {
  const { dir } = forked();
  await w.fails(dir, 'merge', { ref: 'none', refType: 'branch' }, /^Branch 'none' does not exist$/);
  await w.fails(dir, 'merge', { ref: 'none', refType: 'tag' }, /^Tag 'none' does not exist$/);
  await w.fails(dir, 'merge', { ref: 'x', refType: 'blob' }, /^Unknown refType 'blob'$/);
  w.hg(dir, 'update', '--quiet', 'side');
  w.commit(dir, 'm', 'other content');
  w.hg(dir, 'update', '--quiet', 'main');
  await w.fails(dir, 'merge', { ref: 'side', refType: 'branch' }, /conflicts/);
  assert.equal(pending(dir).length, 2);
});

test('rebase moves the current line, fast-forwards or does nothing', { skip }, async () => {
  const { dir, side, main } = forked();
  await w.ok(dir, 'rebase', { upstream: main, refType: 'hash' });
  assert.equal(w.node(dir), main);
  await w.ok(dir, 'rebase', { upstream: 'side', refType: 'branch', ignoreDate: true });
  assert.equal(w.hg(dir, 'log', '--rev=.', '--template={p1node}'), side);
  assert.equal(subject(dir), 'm');
  assert.equal(w.active(dir), 'main');
  // Behind the upstream: a fast-forward.
  w.hg(dir, 'update', '--quiet', 'side');
  await w.ok(dir, 'rebase', { upstream: 'main', refType: 'branch' });
  assert.equal(w.marks(dir).side, w.marks(dir).main);
  await w.fails(dir, 'rebaseInteractive', { upstream: 'main', refType: 'branch' }, /not supported for Mercurial/);
});

test('cherryPick grafts, against a parent for a merge', { skip }, async () => {
  const { dir, side, main } = forked();
  await w.ok(dir, 'cherryPick', { commit: side, recordOrigin: true });
  assert.ok(w.exists(dir, 's'));
  assert.ok(w.hg(dir, 'log', '--rev=.', '--template={desc}').includes(`grafted from ${side}`));
  w.hg(dir, 'update', '--quiet', main);
  await w.ok(dir, 'cherryPick', { commit: side, noCommit: true });
  assert.equal(w.status(dir), 'A s');
  await w.fails(dir, 'cherryPick', { commit: side, parent: 1 }, /^Only a merge commit takes a parent number$/);

  w.hg(dir, 'update', '--quiet', '--clean', 'main');
  w.hg(dir, 'merge', 'side');
  w.hg(dir, 'commit', '-m', 'merge');
  const merge = w.node(dir);
  w.hg(dir, 'update', '--quiet', side);
  await w.fails(dir, 'cherryPick', { commit: merge }, /pick which parent to cherry-pick against/);
  await w.fails(dir, 'cherryPick', { commit: merge, parent: 3 }, /^Invalid parent number '3'$/);
  await w.ok(dir, 'cherryPick', { commit: merge, parent: 2 });
  assert.ok(w.exists(dir, 'm'));
});

test('revert backs a commit out, against a parent for a merge', { skip }, async () => {
  const { dir, main } = forked();
  w.commit(dir, 'n');
  await w.ok(dir, 'revert', { commit: main });
  assert.equal(w.exists(dir, 'm'), false);
  assert.equal(subject(dir), `Backed out changeset ${main.slice(0, 12)}`);
  w.hg(dir, 'merge', 'side');
  w.hg(dir, 'commit', '-m', 'merge');
  const merge = w.node(dir);
  await w.fails(dir, 'revert', { commit: merge }, /pick which parent to revert against/);
  await w.ok(dir, 'revert', { commit: merge, parent: 1 });
  assert.equal(w.exists(dir, 's'), false);
});

test('pullBranch merges a bookmark of the remote into the current branch', { skip }, async () => {
  const server = w.repo();
  w.hg(server, 'bookmark', 'feat');
  const dir = w.clone(server);
  const theirs = w.commit(server, 'theirs');
  w.hg(dir, 'update', '--quiet', 'default');
  w.hg(dir, 'bookmark', 'mine');
  const mine = w.commit(dir, 'mine');

  await w.fails(dir, 'pullBranch', { remote: 'default', shortName: 'feat', squash: true }, /cannot squash/);
  await w.ok(dir, 'pullBranch', { remote: 'default', shortName: 'feat' });
  assert.deepEqual(parents(dir), [mine, theirs]);
  assert.equal(subject(dir), "Merge branch 'feat' of default");
  assert.notEqual(w.marks(dir).feat, theirs, 'the local bookmark of the same name stays');
  // Fetched already: nothing to pull, nothing to merge.
  await w.ok(dir, 'pullBranch', { remote: 'default', shortName: 'feat', noFastForward: true });

  // A remote branch: its marker, else what the remote says once it is here.
  await w.ok(dir, 'merge', { ref: 'feat', refType: 'remote-branch', remote: 'default' });
  const next = w.commit(server, 'next');
  await w.fails(dir, 'merge', { ref: 'feat', refType: 'remote-branch', remote: 'default' }, /^Fetch 'default' first: 'feat' is not here yet$/);
  w.hg(dir, 'pull', '--quiet');
  w.hg(dir, 'bookmark', '--force', '--inactive', `--rev=${next}`, 'feat@default');
  await w.ok(dir, 'merge', { ref: 'feat', refType: 'remote-branch', remote: 'default', noCommit: true });
  assert.equal(pending(dir)[1], next);
});
