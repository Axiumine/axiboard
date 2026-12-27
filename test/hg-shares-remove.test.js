// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Taking shares away and moving them (hg-share-remove.ts), and what the changes panel reads (hg-share-changes.ts):
// nothing a share alone holds goes without being asked for.
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');
const { setup, repoAt } = require('../testing/hg-share-fixtures');

const skip = { skip: fx.skip };
const exists = (file) => fs.existsSync(file);
const shelve = (repo) => fx.hg(repo, ['--config=extensions.shelve=', 'shelve']);
const byHand = (repo, ...args) => fx.hg(repo, ['--config=extensions.share=', ...args]);
const bookmarksIn = (repo) => fx.hg(repo, ['bookmarks', '--template={bookmark}\\n']).split('\n').filter(Boolean);

test('a share with work of its own stays until forced; its commits stay in the repository', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  const remove = (opts) => p.shares.removeWorktree(p.projectId, share, opts);
  fx.commit(share, 'kept', { 'kept.txt': 'k\n' });
  fx.write(share, { 'wip.txt': 'w\n' });
  assert.deepEqual(await remove(), { error: 'The worktree has uncommitted changes', dirty: true });

  fx.hg(share, ['add', 'wip.txt']);
  shelve(share);
  const shelved = await remove();
  assert.match(shelved.error, /^The share has shelved changes, which would be lost with it/);
  assert.equal(shelved.dirty, undefined);
  assert.equal(exists(share), true);

  assert.deepEqual(await remove({ force: true }), { ok: true, branch: 'topic', unmerged: false, branchDeleted: false, branchError: null });
  assert.equal(exists(share), false);
  assert.deepEqual(bookmarksIn(p.app), ['topic']);
  assert.equal(fx.hg(p.app, ['log', '-r', 'topic', '-T', '{desc}']), 'kept');
  assert.equal(exists(path.join(p.app, '.hg', 'axiboard-shares')), false, 'its record went with it');
});

test('the other things only the share holds keep it too', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  const refused = async () => (await p.shares.removeWorktree(p.projectId, share)).error;
  const meta = (name) => path.join(share, '.hg', name);
  for (const [file, what] of [
    ['rebasestate', 'rebase'],
    ['histedit-state', 'histedit'],
    ['graftstate', 'graft'],
    ['shelvedstate', 'unshelve'],
  ]) {
    fs.writeFileSync(meta(file), '');
    assert.ok((await refused()).includes(`an unfinished ${what}`), what);
    fs.rmSync(meta(file));
  }
  fs.mkdirSync(meta('patches'));
  fs.writeFileSync(path.join(meta('patches'), 'series'), 'x\n');
  assert.match(await refused(), /mq patches/);
  fs.rmSync(meta('patches'), { recursive: true });

  // A repository of its own inside the share: status does not look into it.
  fs.mkdirSync(path.join(share, 'tools'));
  repoAt(path.join(share, 'tools', 'inner'));
  assert.match(await refused(), /another repository inside it \(tools[/\\]inner\)/);
  fs.rmSync(path.join(share, 'tools'), { recursive: true });

  // A subrepository is part of the share, and clean: it keeps nothing.
  repoAt(path.join(share, 'sub'));
  fx.commit(share, 'with a subrepository', { '.hgsub': 'sub = sub\n' });
  assert.equal((await p.shares.removeWorktree(p.projectId, share)).ok, true);
});

test('a merge not committed yet keeps the share, with or without changed files', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  fx.commit(share, 'mine', { 'mine.txt': 'm\n' });
  fx.commit(p.app, 'other', { 'other.txt': 'o\n' });
  fx.hg(share, ['merge', '-q', '-r', 'default']);
  assert.deepEqual(await p.shares.removeWorktree(p.projectId, share), { error: 'The worktree has uncommitted changes', dirty: true });
});

test('the main working copy is not removed, and a folder that is no share is not deleted', skip, async (t) => {
  const p = await setup(t);
  await assert.rejects(p.shares.removeWorktree(p.projectId, p.app), /The main worktree cannot be changed here/);
  const { removeShareFolder } = require(require('../testing/paths').file('hg-share-repo'));
  const refused = /not a share of this repository/;
  assert.throws(() => removeShareFolder(p.app, p.app), refused);
  const share = await p.share('topic');
  const other = repoAt(path.join(p.base, 'other'));
  assert.throws(() => removeShareFolder(share, other), refused);
  // A folder that says it is a share but holds the repository it names, or a history of its own.
  const around = path.join(p.base, 'around');
  const inner = repoAt(path.join(around, 'inner'));
  fs.mkdirSync(path.join(around, '.hg'));
  fs.writeFileSync(path.join(around, '.hg', 'sharedpath'), path.join(inner, '.hg'));
  assert.throws(() => removeShareFolder(around, inner), refused);
  fs.writeFileSync(path.join(other, '.hg', 'sharedpath'), path.join(p.app, '.hg'));
  assert.throws(() => removeShareFolder(other, p.app), refused);
  assert.equal(exists(around) && exists(other) && exists(share), true);
});

test('the pre-remove command runs first and its failure keeps the share', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic', { attach: true });
  p.settings({ preRemoveCmd: 'echo busy; exit 1' });
  assert.deepEqual(await p.shares.removeWorktree(p.projectId, share), {
    error: 'The pre-remove command exited with code 1: the worktree was kept',
    hookFailed: true,
    output: 'busy',
  });
  p.settings({ preRemoveCmd: 'echo "$AXIBOARD_BRANCH" > ../ran' });
  assert.equal((await p.shares.removeWorktree(p.projectId, share)).ok, true);
  assert.equal(fs.readFileSync(path.join(path.dirname(share), 'ran'), 'utf8'), 'topic\n');
  assert.deepEqual(p.folders(), [p.workspace], 'detached with it');

  const skipped = await p.share('other');
  p.settings({ preRemoveCmd: 'exit 1' });
  assert.equal((await p.shares.removeWorktree(p.projectId, skipped, { skipPreRemove: true })).ok, true);
});

test('the bookmark goes with the share when asked, unless another working copy is on it', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  const gone = await p.shares.removeWorktree(p.projectId, share, { deleteBranch: true });
  assert.deepEqual([gone.branchDeleted, gone.branchError], [true, null]);
  assert.deepEqual(bookmarksIn(p.app), []);

  const first = await p.share('both');
  const second = await p.share('second');
  byHand(second, 'update', '-q', '-r', 'both');
  const kept = await p.shares.removeWorktree(p.projectId, first, { deleteBranch: true });
  assert.deepEqual([kept.ok, kept.branchDeleted, kept.branchError], [true, false, `both is checked out in ${second}`]);

  const plain = await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'detached' });
  const none = await p.shares.removeWorktree(p.projectId, plain.worktree.path, { deleteBranch: true });
  assert.deepEqual([none.branch, none.branchDeleted, none.branchError], ['', false, null]);
});

test('a share whose folder is gone shows as missing, and removing it forgets it', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  const attached = await p.share('attached', { attach: true });
  fs.rmSync(share, { recursive: true });
  fs.rmSync(attached, { recursive: true });
  fs.rmSync(path.join(p.app, '.hg', 'axiboard-shares'));
  const only = (await p.listed()).at;
  assert.equal(only.has(share), false, 'not recorded any more');
  const missing = only.get(attached);
  assert.deepEqual([missing.exists, missing.prunable, missing.prunableReason, missing.dirty, missing.head, missing.detached], [false, true, 'The folder is gone', null, '', false]);
  await assert.rejects(p.shares.worktreeChanges(p.projectId, attached), /The worktree folder is gone/);
  assert.equal((await p.shares.removeWorktree(p.projectId, attached)).ok, true);
  assert.deepEqual(p.folders(), [p.workspace]);
});

test('a folder that cannot be deleted is the answer', { skip: fx.skipPosix || process.getuid?.() === 0 }, async (t) => {
  const p = await setup(t);
  // A delete that fails half way has emptied the share already: one share for each.
  const removed = await p.share('topic', { path: path.join(p.base, 'locked', 'share') });
  const moved = await p.share('other', { path: path.join(p.base, 'locked', 'other') });
  fs.chmodSync(path.dirname(removed), 0o500);
  try {
    assert.match((await p.shares.removeWorktree(p.projectId, removed)).error, /EACCES|EPERM/);
    assert.match((await p.shares.moveWorktree(p.projectId, moved, path.join(p.base, 'moved'))).error, /EACCES|EPERM/);
  } finally {
    fs.chmodSync(path.dirname(removed), 0o700);
  }
});

test('a bookmark no working copy is on can be deleted', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('held');
  fx.hg(p.app, ['bookmark', '-i', 'free']);
  const drop = (name) => p.shares.deleteBranch(p.projectId, p.app, name);
  assert.deepEqual(await drop('held'), { error: `held is checked out in ${share}` });
  assert.deepEqual(await drop('nope'), { error: 'No bookmark named nope' });
  assert.deepEqual(await drop(undefined), { error: 'No bookmark named (empty)' });
  assert.deepEqual(await drop(' free '), { ok: true });
  assert.deepEqual(bookmarksIn(p.app), ['held']);
});

test('"remove merged" offers the shares whose bookmark the base holds', skip, async (t) => {
  const p = await setup(t);
  const fresh = await p.share('fresh');
  const done = await p.share('done');
  const open = await p.share('open');
  const busy = await p.share('busy');
  await p.shares.createWorktree(p.projectId, { repoPath: p.app, mode: 'detached' });
  fx.commit(done, 'done work', { 'done.txt': 'd\n' });
  byHand(p.app, 'update', '-q', '-r', 'done');
  byHand(p.app, 'bookmark', '-i', 'trunk');
  fx.commit(open, 'open work', { 'open.txt': 'o\n' });
  fx.write(busy, { 'wip.txt': 'w\n' });

  const merged = await p.shares.mergedWorktrees(p.projectId, p.app, '');
  assert.equal(merged.base, 'main checkout');
  assert.deepEqual(
    merged.worktrees.map((item) => [item.path, item.branch, item.eligible, item.dirty, item.reason, item.fresh]),
    [
      [busy, 'busy', false, true, 'Uncommitted changes', true],
      [done, 'done', true, false, '', false],
      [fresh, 'fresh', true, false, '', true],
    ],
  );
  const onTrunk = await p.shares.mergedWorktrees(p.projectId, p.app, 'trunk');
  assert.deepEqual(onTrunk.worktrees.map((item) => item.branch).sort(), ['busy', 'done', 'fresh']);
  assert.deepEqual(await p.shares.mergedWorktrees(p.projectId, p.app, 'nope'), { error: 'No bookmark named nope' });
  fx.hg(p.app, ['bookmark', '-i', '-r', '0', '@']);
  assert.equal((await p.shares.mergedWorktrees(p.projectId, p.app)).base, '@');

  const bare = path.join(p.workspace, 'bare');
  fs.mkdirSync(bare);
  fx.hg(bare, ['init']);
  assert.deepEqual(await p.shares.mergedWorktrees(p.projectId, bare), { error: 'This repository has no commit yet' });
});

test("a share moves with its record and the project's folder", skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic', { attach: true });
  const move = (from, to) => p.shares.moveWorktree(p.projectId, from, to);
  assert.deepEqual(await move(share, share), { ok: true, path: share });
  assert.deepEqual(await move(share, ' '), { error: 'Choose where to move the worktree' });
  assert.deepEqual(await move(share, p.app), { error: `${p.app} already exists` });
  assert.match((await move(share, path.join(share, 'inside'))).error, /EINVAL/);

  const target = path.join(p.base, 'moved', 'topic');
  assert.deepEqual(await move(share, target), { ok: true, path: target });
  assert.deepEqual(p.folders(), [p.workspace, target]);
  assert.equal((await p.listed()).at.get(target).branch, 'topic');
  assert.equal(fx.hg(target, ['status']), '');

  await p.shares.detachFromProject(p.projectId, target);
  const again = path.join(p.base, 'again');
  assert.deepEqual(await move(target, again), { ok: true, path: again });
  assert.equal((await p.listed()).at.has(again), true);

  fs.rmSync(again, { recursive: true });
  assert.match((await move(again, share)).error, /folder is missing/);
});

test('a share made with a relative path, or by hand, is moved only when it stays whole', skip, async (t) => {
  const p = await setup(t);
  const hand = path.join(p.workspace, 'hand');
  byHand(p.app, 'share', '-q', p.app, hand);
  const relative = path.join(p.workspace, 'relative');
  byHand(p.app, 'share', '-q', '--relative', p.app, relative);
  assert.match((await p.shares.moveWorktree(p.projectId, relative, path.join(p.base, 'r'))).error, /relative path/);
  assert.equal((await p.shares.moveWorktree(p.projectId, hand, path.join(p.base, 'h'))).ok, true);
});

test('the changes panel reads what is uncommitted, shelved and not pushed', skip, async (t) => {
  const p = await setup(t);
  const share = await p.share('topic');
  fx.commit(share, 'mine', { 'mine.txt': 'a\nb\n' });
  fx.write(share, { 'mine.txt': 'a\nc\n' });
  shelve(share);
  fx.write(share, { 'mine.txt': 'a\nd\n' });

  const local = await p.shares.worktreeChanges(p.projectId, share);
  assert.deepEqual([local.ok, local.hg, local.isMain, local.branch, local.detached, local.operation, local.shelved, local.changesTotal, local.lastCommit.subject], [true, true, false, 'topic', false, null, 1, 1, 'mine']);
  assert.equal(local.changes[0].path, 'mine.txt');
  assert.deepEqual([local.unpushed.kind, local.unpushed.base, local.unpushed.total, local.unpushed.truncated], ['local', 'default', 1, false]);
  const [commit] = local.unpushed.commits;
  assert.deepEqual([commit.subject, commit.author, commit.files, commit.insertions, commit.deletions], ['mine', 'Test', 1, 2, 0]);
  assert.ok(commit.hash.startsWith(commit.shortHash) && commit.time > 0);

  const diff = await p.shares.worktreeFileDiff(p.projectId, share, 'mine.txt');
  assert.equal(diff.ok, true);
  assert.match(diff.diff, /\+d/);
  await assert.rejects(p.shares.worktreeFileDiff(p.projectId, share, 7));

  const main = await p.shares.worktreeChanges(p.projectId, p.app);
  assert.deepEqual([main.isMain, main.detached, main.shelved, main.unpushed.kind, main.unpushed.total], [true, false, 0, 'none', 0]);

  fs.appendFileSync(path.join(share, '.hg', 'hgrc'), `\n[paths]\ndefault = ${path.join(p.base, 'upstream')}\n`);
  const pushed = await p.shares.worktreeChanges(p.projectId, share);
  assert.deepEqual([pushed.unpushed.kind, pushed.unpushed.base, pushed.unpushed.total], ['upstream', 'default', 2]);
});

test('a folder that is no Mercurial checkout has no state to read', skip, async (t) => {
  // A literal path, so that Knip sees the export used.
  const { checkoutState } = require('../src/main/hg-share-changes');
  await assert.rejects(checkoutState(fx.tempDir(t)), /not a Mercurial checkout/);
});

test('a long list of commits is cut, and a repository without commits has nothing to compare', skip, async (t) => {
  const p = await setup(t);
  const many = path.join(p.workspace, 'many');
  fs.mkdirSync(many);
  fx.hg(many, ['init']);
  const empty = path.join(p.base, 'empty-share');
  byHand(many, 'share', '-q', many, empty);
  p.db.upsertProjectFolder({ projectId: p.projectId, path: empty });
  const bare = await p.shares.worktreeChanges(p.projectId, empty);
  assert.deepEqual([bare.detached, bare.unpushed.kind, bare.lastCommit], [true, 'none', null]);

  fx.hg(many, ['debugbuilddag', '+201']);
  fs.appendFileSync(path.join(empty, '.hg', 'hgrc'), `\n[paths]\ndefault = ${many}\n`);
  byHand(empty, 'update', '-q', '-r', 'tip');
  const long = await p.shares.worktreeChanges(p.projectId, empty);
  assert.deepEqual([long.unpushed.total, long.unpushed.commits.length, long.unpushed.truncated], [201, 200, true]);
});
