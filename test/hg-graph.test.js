// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph.ts, the History of a Mercurial repository: the graph's page, its order, what the Branches dropdown
// picks and what names each commit, with real repositories.
const srcPaths = require('../testing/paths');
const { test, after, afterEach, mock } = require('node:test');
const assert = require('node:assert/strict');
const cp = require('child_process');
const fs = require('fs');
const path = require('path');
const { skip, hg, newRepo, folder, write, commit, nodeOf, cleanup } = require('../testing/hg-graph-repo');

const graph = require(srcPaths.file('hg-graph'));

after(cleanup);
afterEach(() => mock.restoreAll());

/** A repository with a merged named branch, a bookmark, a tag and a local tag, and two dates out of line. */
function history() {
  const dir = newRepo();
  const first = commit(dir, 'first', { files: { 'a.txt': 'one\n' }, date: 1000 });
  hg(dir, 'branch', '--quiet', 'side');
  const side = commit(dir, 'on the side', { files: { 'b.txt': 'two\n' }, date: 3000 });
  hg(dir, 'update', '--quiet', first);
  const main = commit(dir, 'on default', { files: { 'c.txt': 'three\n' }, date: 2000 });
  const late = commit(dir, 'on default again', { files: { 'c.txt': 'three\nfour\n' }, date: 4000 });
  hg(dir, 'merge', '--quiet', side);
  const merge = commit(dir, 'merge side', { date: 5000 });
  hg(dir, 'tag', '--local', '--rev', main, 'here');
  hg(dir, 'tag', '--rev', first, '--date', '6000 0', 'v1');
  const tagging = nodeOf(dir);
  return { dir, first, side, main, late, merge, tagging };
}

const hashes = (result) => result.commits.map((c) => c.hash);
const names = (refs) => refs.map((ref) => ref.name);

test('the page holds commits newest first, each after its children, with refs and the checked out one', { skip }, async () => {
  const repo = history();
  const result = await graph.getProjectGitGraph(repo.dir);
  assert.equal(result.ok, true);
  assert.equal(result.hasMore, false);
  assert.deepEqual(hashes(result), [repo.tagging, repo.merge, repo.late, repo.side, repo.main, repo.first]);
  const [tagging, merge, , side, , first] = result.commits;
  assert.equal(tagging.isHead, true);
  assert.deepEqual(tagging.refs.heads, ['default']);
  assert.deepEqual(merge.parents, [repo.late, repo.side]);
  assert.deepEqual(first.parents, []);
  assert.deepEqual(first.refs, { heads: [], remotes: [], tags: ['v1'] });
  assert.deepEqual(side.refs.heads, ['side']);
  assert.equal(first.shortHash, repo.first.slice(0, 12));
  assert.equal(first.authorName, 'Ann Lee');
  assert.equal(first.committerEmail, 'ann@example.com');
  assert.equal(first.authorDate, '1970-01-01T00:16:40+00:00');
  assert.equal(first.commitDate, first.authorDate);
  assert.equal(first.subject, 'first');
  assert.deepEqual(result.refs.heads, [
    { name: 'default', hash: repo.tagging, isHead: true, upstream: null },
    { name: 'side', hash: repo.side, isHead: false, upstream: null },
  ]);
  assert.deepEqual(result.refs.remotes, []);
  assert.deepEqual(result.refs.tags, [
    { name: 'here', hash: repo.main, annotated: false },
    { name: 'v1', hash: repo.first, annotated: false },
  ]);
  assert.deepEqual(result.stashes, []);
  assert.equal(result.uncommitted, null);
});

test('pages, Load More and the order by topology', { skip }, async () => {
  const repo = history();
  const page = await graph.getProjectGitGraph(repo.dir, { limit: 2, order: 'author-date' });
  assert.deepEqual(hashes(page), [repo.tagging, repo.merge]);
  assert.equal(page.hasMore, true);
  const next = await graph.getProjectGitGraph(repo.dir, { limit: '2', skip: 2, refsUnchanged: true });
  assert.deepEqual(hashes(next), [repo.late, repo.side]);
  assert.equal(next.refs, null);
  assert.equal(next.commits[1].refs, undefined);
  const last = await graph.getProjectGitGraph(repo.dir, { skip: 5, refsUnchanged: true });
  assert.deepEqual(hashes(last), [repo.first]);
  assert.equal(last.hasMore, false);
  const topo = await graph.getProjectGitGraph(repo.dir, { order: 'topo' });
  assert.deepEqual(hashes(topo), [repo.tagging, repo.merge, repo.side, repo.late, repo.main, repo.first]);
});

test('the Branches dropdown: named refs, tags, first parents, Show Tags off', { skip }, async () => {
  const repo = history();
  const only = async (opts) => hashes(await graph.getProjectGitGraph(repo.dir, opts));
  assert.deepEqual(await only({ branches: ['side', 'gone'] }), [repo.side, repo.first]);
  assert.deepEqual(await only({ branches: [] }), []);
  assert.deepEqual(await only({ branches: [], tags: ['here'] }), [repo.main, repo.first]);
  assert.deepEqual(await only({ branches: ['side'], tags: ['here'] }), [repo.side, repo.main, repo.first]);
  assert.deepEqual(await only({ firstParentOnly: true }), [repo.tagging, repo.merge, repo.late, repo.side, repo.main, repo.first]);
  assert.deepEqual(await only({ branches: ['default'], firstParentOnly: true }), [repo.tagging, repo.merge, repo.late, repo.main, repo.first]);
  const plain = await graph.getProjectGitGraph(repo.dir, { showTags: false, showStashes: false, showUncommittedChanges: false });
  assert.deepEqual(plain.refs.tags, []);
  assert.deepEqual(plain.commits.at(-1).refs, undefined);
});

test('following first parents, a merged line with no name of its own is left out', { skip }, async () => {
  const dir = newRepo();
  const first = commit(dir, 'first', { files: { a: '1\n' }, date: 1000 });
  const other = commit(dir, 'other', { files: { b: '1\n' }, date: 2000 });
  hg(dir, 'update', '--quiet', first);
  const main = commit(dir, 'main', { files: { c: '1\n' }, date: 3000 });
  hg(dir, 'merge', '--quiet', other);
  const merge = commit(dir, 'merge', { date: 4000 });
  assert.deepEqual(hashes(await graph.getProjectGitGraph(dir, { firstParentOnly: true, showTags: false })), [merge, main, first]);
});

test('bookmarks, the active one, and `default` under a bookmark', { skip }, async () => {
  const dir = newRepo();
  const first = commit(dir, 'first', { files: { a: '1\n' } });
  hg(dir, 'bookmark', 'work');
  const active = await graph.getProjectGitGraph(dir);
  assert.deepEqual(active.refs.heads, [{ name: 'work', hash: first, isHead: true, upstream: null }]);
  hg(dir, 'bookmark', '--inactive');
  const inactive = await graph.getProjectGitGraph(dir);
  assert.deepEqual(names(inactive.refs.heads), ['default', 'work']);
  assert.deepEqual(
    inactive.refs.heads.map((head) => head.isHead),
    [true, false],
  );
  hg(dir, 'bookmark', '--rev', first, 'zz');
  hg(dir, 'update', '--quiet', 'work');
  const second = commit(dir, 'second', { files: { a: '2\n' } });
  const moved = await graph.getProjectGitGraph(dir);
  assert.deepEqual(names(moved.refs.heads), ['work', 'zz']);
  assert.equal(moved.refs.heads[0].hash, second);
});

test('a branch named and not committed to yet is what is checked out', { skip }, async () => {
  const dir = newRepo();
  const first = commit(dir, 'first', { files: { a: '1\n' } });
  hg(dir, 'branch', '--quiet', 'soon');
  const result = await graph.getProjectGitGraph(dir, { showUncommittedChanges: false });
  assert.deepEqual(result.refs.heads, [
    { name: 'default', hash: first, isHead: false, upstream: null },
    { name: 'soon', hash: first, isHead: true, upstream: null },
  ]);
});

test('a repository with no commit, and a folder with no repository', { skip }, async () => {
  const dir = newRepo();
  write(dir, 'new.txt', 'a\nb\n');
  const empty = await graph.getProjectGitGraph(dir);
  assert.deepEqual(empty.commits, []);
  assert.deepEqual(empty.refs, { heads: [], remotes: [], tags: [] });
  assert.deepEqual(empty.uncommitted, {
    changeCount: 1,
    stagedCount: 0,
    changes: [{ path: 'new.txt', oldPath: null, status: 'untracked', insertions: 2, deletions: 0 }],
  });
  await assert.rejects(graph.getProjectGitGraph(folder()), /no repository|not found/i);
});

test('a long history is read in several calls, in order', { skip }, async () => {
  const dir = newRepo();
  hg(dir, 'debugbuilddag', '+520');
  const result = await graph.getProjectGitGraph(dir, { limit: 510, showUncommittedChanges: false });
  assert.equal(result.commits.length, 510);
  assert.equal(result.hasMore, true);
  assert.deepEqual(result.commits[500].parents, [result.commits[501].hash]);
});

test('uncommitted changes with their line counts, and what is chosen for the commit', { skip }, async () => {
  const dir = newRepo();
  commit(dir, 'first', { files: { 'a b.txt': 'one\ntwo\n', 'gone.txt': 'x\n', 'moved.txt': 'm\n', 'lost.txt': 'l\n' } });
  write(dir, 'a b.txt', 'one\nthree\nfour\n');
  hg(dir, 'remove', 'gone.txt');
  hg(dir, 'rename', 'moved.txt', 'kept.txt');
  fs.rmSync(path.join(dir, 'lost.txt'));
  write(dir, 'staged.txt', 's\n');
  write(dir, 'loose.txt', 'u\nv\n');
  require(srcPaths.file('hg-status')).hgChoose(dir, ['a b.txt', 'staged.txt'], true);
  const { uncommitted } = await graph.getProjectGitGraph(dir);
  const rows = Object.fromEntries(uncommitted.changes.map((c) => [c.path, [c.status, c.oldPath, c.insertions, c.deletions]]));
  assert.deepEqual(rows, {
    'a b.txt': ['modified', null, 2, 1],
    'gone.txt': ['deleted', null, 0, 1],
    'kept.txt': ['renamed', 'moved.txt', 0, 0],
    'lost.txt': ['deleted', null, 0, 0],
    'loose.txt': ['untracked', null, 2, 0],
    'staged.txt': ['added', null, 1, 0],
  });
  assert.equal(uncommitted.changeCount, 6);
  assert.equal(uncommitted.stagedCount, 2);
});

/** hg as it is, but the commands `fails` picks answer with an error. */
function breaking(fails) {
  const real = cp.execFile;
  mock.method(cp, 'execFile', (file, args, options, done) => {
    if (!fails(args)) return real(file, args, options, done);
    process.nextTick(done, Object.assign(new Error('broken'), { code: 255 }), '', 'abort: broken');
    return undefined;
  });
}

test('shelves or changes that cannot be read are logged and left out, not the graph', { skip }, async () => {
  const dir = newRepo();
  commit(dir, 'first', { files: { a: '1\n' } });
  write(dir, 'a', '2\n');
  fs.mkdirSync(path.join(dir, '.hg', 'shelved', 'folder.patch'), { recursive: true });
  const infos = [];
  graph.init({ log: { info: (...args) => infos.push(args) } });
  breaking((args) => args.includes('status'));
  const result = await graph.getProjectGitGraph(dir);
  assert.equal(result.commits.length, 1);
  assert.deepEqual(result.stashes, []);
  assert.equal(result.uncommitted, null);
  assert.deepEqual(infos.map(([what]) => what).sort(), ['[hg-graph] shelves failed', '[hg-graph] uncommitted changes failed']);
  graph.init();
});

test('a patch that cannot be read leaves the files without counts', { skip }, async () => {
  const dir = newRepo();
  commit(dir, 'first', { files: { a: '1\n' } });
  write(dir, 'a', '2\n');
  breaking((args) => args.includes('diff'));
  const { uncommitted } = await graph.getProjectGitGraph(dir);
  assert.deepEqual(uncommitted.changes, [{ path: 'a', oldPath: null, status: 'modified', insertions: 0, deletions: 0 }]);
});
