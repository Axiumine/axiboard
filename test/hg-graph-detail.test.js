// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// hg-graph.ts: one commit, a comparison, a file at a revision and its two sides, the shelves as stashes, the
// user, the paths and a tag, with real repositories.
const srcPaths = require('../testing/paths');
const { test, after } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const { AUTHOR, hgrc, skip, hg, newRepo, write, commit, cleanup } = require('../testing/hg-graph-repo');

const graph = require(srcPaths.file('hg-graph'));
const rev = require(srcPaths.file('hg-graph-rev'));
const changes = require(srcPaths.file('hg-graph-changes'));
const order = require(srcPaths.file('hg-graph-order'));

after(cleanup);

const BINARY = '\0\x01\x02';

/** A commit that changes, removes, renames, copies and adds files, on a first one. */
function changed() {
  const dir = newRepo();
  const first = commit(dir, 'first', {
    files: { 'a b.txt': 'one\ntwo\n', 'gone.txt': 'x\ny\n', 'moved.txt': '1\n2\n3\n', 'from.txt': 'c\n', bin: BINARY },
  });
  write(dir, 'a b.txt', 'one\n++ three\n');
  write(dir, 'bin', `${BINARY}\x03`);
  write(dir, 'new.txt', '-- n\n');
  write(dir, 'empty', '');
  hg(dir, 'remove', 'gone.txt');
  hg(dir, 'rename', 'moved.txt', 'kept.txt');
  write(dir, 'kept.txt', '1\n2\nthree\n');
  hg(dir, 'copy', 'from.txt', 'to.txt');
  const second = commit(dir, 'second ünicode\n\nwhy it was done\nand how', { args: ['--user', 'x@example.com'] });
  return { dir, first, second };
}

const rowsOf = (files) => Object.fromEntries(files.map((f) => [f.path, [f.status, f.oldPath, f.insertions, f.deletions]]));

const SECOND_ROWS = {
  'a b.txt': ['modified', null, 1, 1],
  bin: ['modified', null, 0, 0],
  empty: ['added', null, 0, 0],
  'gone.txt': ['deleted', null, 0, 2],
  'kept.txt': ['renamed', 'moved.txt', 1, 1],
  'new.txt': ['added', null, 1, 0],
  'to.txt': ['added', null, 0, 0],
};

test('a commit in full: its message, its parents and its files with their counts', { skip }, async () => {
  const repo = changed();
  const detail = await graph.getGitGraphCommitDetail(repo.dir, repo.second.toUpperCase());
  assert.equal(detail.ok, true);
  assert.equal(detail.commit.hash, repo.second);
  assert.equal(detail.commit.subject, 'second ünicode');
  assert.equal(detail.commit.body, 'why it was done\nand how');
  assert.deepEqual(detail.commit.parents, [repo.first]);
  assert.equal(detail.commit.authorName, 'x@example.com');
  assert.equal(detail.commit.authorEmail, 'x@example.com');
  assert.equal(detail.commit.isHead, false);
  assert.deepEqual(detail.commit.refs, { heads: [], remotes: [], tags: [] });
  assert.deepEqual(rowsOf(detail.files), SECOND_ROWS);
  const root = await graph.getGitGraphCommitDetail(repo.dir, repo.first.slice(0, 12));
  assert.equal(root.commit.body, '');
  assert.equal(root.files.length, 5);
  assert.ok(root.files.every((f) => f.status === 'added'));
});

test('a commit that is not there, and a value that is not a hash', { skip }, async () => {
  const repo = changed();
  await assert.rejects(graph.getGitGraphCommitDetail(repo.dir, 'abcdef123456'), /Commit not found: abcdef123456/);
  await assert.rejects(graph.getGitGraphCommitDetail(repo.dir, 'tip'), /hash: 'tip' is not a valid commit hash/);
  await assert.rejects(graph.getGitGraphCommitDetail(repo.dir, '--config=a.b=c'), /Invalid hash/);
  await assert.rejects(graph.getGitGraphCompareDetail(repo.dir, 'all()'), /not a valid commit hash/);
  await assert.rejects(graph.getGitGraphCompareDetail(repo.dir, repo.first, 'all()'), /not a valid commit hash/);
});

test('two commits compared, and a commit against the working directory', { skip }, async () => {
  const repo = changed();
  const both = await graph.getGitGraphCompareDetail(repo.dir, repo.first, repo.second);
  assert.deepEqual(rowsOf(both.files), SECOND_ROWS);
  write(repo.dir, 'loose.txt', 'u\nv\nw\n');
  fs.rmSync(path.join(repo.dir, 'new.txt'));
  const working = await graph.getGitGraphCompareDetail(repo.dir, repo.second, null);
  assert.deepEqual(rowsOf(working.files), { 'loose.txt': ['untracked', null, 3, 0], 'new.txt': ['deleted', null, 0, 0] });
  const since = await graph.getGitGraphCompareDetail(repo.dir, repo.first);
  assert.deepEqual(rowsOf(since.files)['a b.txt'], ['modified', null, 1, 1]);
});

test('a file at a revision: a hash, its parent, HEAD, a bookmark, a tag or a branch', { skip }, async () => {
  const repo = changed();
  hg(repo.dir, 'bookmark', '--rev', repo.first, 'we "quote"');
  hg(repo.dir, 'tag', '--local', '--rev', repo.first, 'v1');
  const at = async (revision, file = 'a b.txt') => (await graph.getGitGraphFileAtRevision(repo.dir, revision, file)).content;
  assert.equal(await at(repo.first), 'one\ntwo\n');
  assert.equal(await at(`${repo.second}^`), 'one\ntwo\n');
  assert.equal(await at(repo.second), 'one\n++ three\n');
  assert.equal(await at('HEAD'), 'one\n++ three\n');
  assert.equal(await at('we "quote"'), 'one\ntwo\n');
  assert.equal(await at('v1'), 'one\ntwo\n');
  assert.equal(await at('default'), 'one\n++ three\n');
  await assert.rejects(at(repo.first, 'new.txt'), /no such file/i);
  await assert.rejects(at('no such name'), /empty revision set/i);
  await assert.rejects(at('-r'), /Invalid rev/);
  await assert.rejects(at('HEAD', '../out'), /outside the repository/);
  await assert.rejects(at('HEAD', '.'), /outside the repository/);
  await assert.rejects(at('HEAD', ''), /path is required/);
  await assert.rejects(at('HEAD', 7), /path is required/);
});

test('the two sides of a file: two revisions, or a revision and the disk', { skip }, async () => {
  const repo = changed();
  const sides = (from, to, file = 'a b.txt') => graph.getGitGraphFileDiffBetween(repo.dir, from, to, file);
  assert.deepEqual(await sides(`${repo.second}^`, repo.second), { ok: true, oldContent: 'one\ntwo\n', newContent: 'one\n++ three\n' });
  assert.deepEqual(await sides(`${repo.first}^`, repo.first), { ok: true, oldContent: '', newContent: 'one\ntwo\n' });
  assert.deepEqual(await sides(repo.first, repo.second, 'gone.txt'), { ok: true, oldContent: 'x\ny\n', newContent: '' });
  write(repo.dir, 'a b.txt', 'on disk\n');
  assert.deepEqual(await sides('HEAD', null), { ok: true, oldContent: 'one\n++ three\n', newContent: 'on disk\n' });
  assert.deepEqual(await sides(repo.first, undefined, 'new.txt'), { ok: true, oldContent: '', newContent: '-- n\n' });
  assert.deepEqual(await sides(repo.first, null, 'bin'), { ok: false, error: 'File type cannot be previewed' });
  await assert.rejects(sides(null, null), /Invalid fromRev/);
  await assert.rejects(sides(repo.first, ''), /Invalid toRev/);
});

test('a file of a revision too long to be read is refused in words, not shown as empty', { skip }, async () => {
  const dir = newRepo();
  // More than the 16 MB hg's answer is given.
  commit(dir, 'huge', { files: { huge: `${'x'.repeat(1023)}\n`.repeat(17 * 1024) } });
  const second = commit(dir, 'short', { files: { huge: 'short\n' } });
  const refused = { ok: false, error: 'File is too large to preview' };
  assert.deepEqual(await graph.getGitGraphFileDiffBetween(dir, `${second}^`, second, 'huge'), refused);
  assert.deepEqual(await graph.getGitGraphFileDiffBetween(dir, second, `${second}^`, 'huge'), refused);
  await assert.rejects(graph.getGitGraphFileAtRevision(dir, `${second}^`, 'huge'), { message: 'File is too large to preview' });
});

/** A repository with two shelves, the second on a named branch. `config` turns hg's internal phase on. */
function shelved(...config) {
  const dir = newRepo(...config);
  const first = commit(dir, 'first', { files: { a: '1\n' } });
  write(dir, 'a', '2\n');
  hg(dir, 'shelve', '--quiet', '--name', 'older one', '--message', '# not a header\n\nsecond line', '--date', '1000 -3600');
  hg(dir, 'branch', '--quiet', 'side');
  const second = commit(dir, 'on side', { files: { b: '1\n' } });
  write(dir, 'a', '3\n');
  hg(dir, 'shelve', '--quiet', '--name', 'newer', '--date', '2000 5400');
  const folder = path.join(dir, '.hg', 'shelved');
  fs.utimesSync(path.join(folder, 'older one.patch'), 1000, 1000);
  return { dir, first, second, folder };
}

for (const [kind, config] of [
  ['kept in bundles', []],
  ['kept as internal commits', ['format.use-internal-phase=yes']],
]) {
  test(`shelves ${kind} are the stashes, and each can be read`, { skip }, async () => {
    const repo = shelved(...config);
    const { stashes, commits } = await graph.getProjectGitGraph(repo.dir);
    assert.deepEqual(
      commits.map((c) => c.hash),
      [repo.second, repo.first],
    );
    assert.deepEqual(
      stashes.map((s) => [s.ref, s.index, s.branch, s.baseCommitHash, s.date]),
      [
        ['newer', 0, 'side', repo.second, '1969-12-31T23:03:20-01:30'],
        ['older one', 1, 'default', repo.first, '1970-01-01T01:16:40+01:00'],
      ],
    );
    assert.equal(stashes[1].message, '# not a header\n\nsecond line');
    const { hash } = stashes[1];
    const detail = await graph.getGitGraphCommitDetail(repo.dir, hash);
    assert.equal(detail.commit.subject, '# not a header');
    assert.deepEqual(rowsOf(detail.files), { a: ['modified', null, 1, 1] });
    const compare = await graph.getGitGraphCompareDetail(repo.dir, repo.first, hash);
    assert.deepEqual(rowsOf(compare.files), { a: ['modified', null, 1, 1] });
    assert.equal((await graph.getGitGraphFileAtRevision(repo.dir, hash, 'a')).content, '2\n');
    assert.deepEqual(await graph.getGitGraphFileDiffBetween(repo.dir, `${hash}^`, hash, 'a'), { ok: true, oldContent: '1\n', newContent: '2\n' });
  });
}

test('a shelve with no bundle is read from the repository; what is no shelve is passed over', { skip }, async () => {
  const repo = shelved('format.use-internal-phase=yes');
  fs.rmSync(path.join(repo.folder, 'newer.hg'));
  fs.writeFileSync(path.join(repo.folder, 'odd.patch'), 'not a patch of hg\n');
  fs.writeFileSync(path.join(repo.folder, 'header.patch'), '# HG changeset patch\n# Node ID 0123456789012345678901234567890123456789');
  const { stashes } = await graph.getProjectGitGraph(repo.dir);
  assert.deepEqual(stashes.map((s) => s.ref).sort(), ['header', 'newer', 'older one']);
  const header = stashes.find((s) => s.ref === 'header');
  assert.deepEqual([header.baseCommitHash, header.branch, header.date], [null, 'default', '1970-01-01T00:00:00+00:00']);
  const newer = stashes.find((s) => s.ref === 'newer');
  const detail = await graph.getGitGraphCommitDetail(repo.dir, newer.hash);
  assert.deepEqual(rowsOf(detail.files), { a: ['modified', null, 1, 1] });
});

test('the user of the repository and of the computer, read apart', { skip }, async () => {
  const dir = newRepo();
  const none = await graph.getGitGraphUserDetails(dir);
  assert.deepEqual(none, { ok: true, details: { local: { name: null, email: null }, global: { name: null, email: null } } });
  fs.writeFileSync(hgrc, `[ui]\nusername = ${AUTHOR}\n`);
  try {
    const global = await graph.getGitGraphUserDetails(dir);
    assert.deepEqual(global.details, { local: { name: null, email: null }, global: { name: 'Ann Lee', email: 'ann@example.com' } });
    write(dir, '.hg/hgrc', '[ui]\nusername = Only Name\n');
    const link = `${dir}-link`;
    fs.symlinkSync(dir, link);
    const both = await graph.getGitGraphUserDetails(link);
    assert.deepEqual(both.details, { local: { name: 'Only Name', email: null }, global: { name: 'Ann Lee', email: 'ann@example.com' } });
  } finally {
    fs.writeFileSync(hgrc, '');
  }
});

test('the paths are the remotes', { skip }, async () => {
  const dir = newRepo();
  assert.deepEqual(await graph.getGitGraphRemotes(dir), { ok: true, remotes: [] });
  write(dir, '.hg/hgrc', '[paths]\ndefault = https://example.com/repo\ndefault:pushurl = ssh://hg@example.com/repo\nother = https://example.org/other\n');
  assert.deepEqual((await graph.getGitGraphRemotes(dir)).remotes, [
    { name: 'default', url: 'https://example.com/repo', pushUrl: 'ssh://hg@example.com/repo' },
    { name: 'other', url: 'https://example.org/other', pushUrl: 'https://example.org/other' },
  ]);
});

test('a tag is a name and a commit', { skip }, async () => {
  const dir = newRepo();
  const first = commit(dir, 'first', { files: { a: '1\n' } });
  hg(dir, 'tag', '--local', 'v1');
  assert.deepEqual(await graph.getGitGraphTagDetails(dir, 'v1'), {
    ok: true,
    tag: { name: 'v1', tagger: null, email: null, date: null, message: '', objectHash: first, commitHash: first },
  });
  await assert.rejects(graph.getGitGraphTagDetails(dir, 'tip'), /Tag not found: tip/);
  await assert.rejects(graph.getGitGraphTagDetails(dir, undefined), /Tag not found: undefined/);
});

test('a user with no address, a date either side of UTC, and a patch with paths hg marks with a tab', () => {
  assert.deepEqual(rev.splitUser('bob'), { name: 'bob', email: '' });
  assert.deepEqual(rev.splitUser('Bob B <b@x.io>'), { name: 'Bob B', email: 'b@x.io' });
  assert.deepEqual(rev.splitUser('<b@x.io> later'), { name: '<b@x.io> later', email: '' });
  assert.equal(rev.isoDate(0.5, -19800), '1970-01-01T05:30:00+05:30');
  assert.equal(rev.isoDate(3600, 3600), '1970-01-01T00:00:00-01:00');
  const patch = 'diff --git a/a b b/a b\n--- a/a b\t\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-x\n\\ No newline at end of file\n';
  assert.deepEqual([...changes.patchLineCounts(patch)], [['a b', { insertions: 0, deletions: 1 }]]);
});

/** A made-up history of `size` commits with several heads, merges and dates out of line, the same every run. */
function madeUp(size) {
  const nodes = [];
  let seed = 7;
  const next = (below) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return Math.floor(seed / 65536) % below;
  };
  for (let at = 0; at < size; at += 1) {
    const parents = [];
    if (at) parents.push(nodes[next(at)]);
    if (at > 3 && next(3) === 0) {
      const other = nodes[next(at)];
      if (other !== parents[0]) parents.push(other);
    }
    nodes.push({ rev: at, hash: String(at), time: next(20), parents });
  }
  return nodes;
}

test('by date, the newest commit free to come is next, however many heads wait', () => {
  const nodes = madeUp(300);
  const set = new Set(nodes);
  const free = (node, done) => nodes.every((child) => !child.parents.includes(node) || done.has(child));
  const done = new Set();
  const expected = [];
  while (done.size < nodes.length) {
    const ready = nodes.filter((node) => !done.has(node) && free(node, done));
    ready.sort((a, b) => b.time - a.time || b.rev - a.rev);
    done.add(ready[0]);
    expected.push(ready[0].rev);
  }
  assert.deepEqual(
    order.ordered(set, 'date', 300).map((node) => node.rev),
    expected,
  );
  assert.deepEqual(
    order.ordered(set, 'date', 10).map((node) => node.rev),
    expected.slice(0, 10),
  );
  const topo = order.ordered(set, 'topo', 300);
  assert.equal(topo.length, 300);
  const seen = new Set();
  for (const node of topo) {
    assert.ok(free(node, seen), 'a child comes before its parents');
    seen.add(node);
  }
});
