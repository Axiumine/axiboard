// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const fs = require('fs');
const path = require('path');
const fx = require('../testing/hg-fixtures');

const { sideDiff, fileDiff, readStagedChanges } = require(srcPaths.file('hg-diff'));
const { stageFiles } = require(srcPaths.file('hg-changes'));
const model = require(srcPaths.file('public/git-diff-model'));

const changed = (diff) =>
  model
    .parseUnifiedDiff(diff)
    .hunks.flatMap((h) => h.lines)
    .filter((l) => l.kind !== 'context')
    .map((l) => [l.kind, l.text]);

test('a chosen file has its diff on the staged side, any other on the unstaged one', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { 'f.txt': 'one\n2\nthree\n' });
  const unstaged = await sideDiff(repo, 'f.txt', 'unstaged');
  assert.deepEqual(changed(unstaged.diff), [
    ['remove', 'two'],
    ['add', '2'],
  ]);
  assert.match(unstaged.diffId, /^[0-9a-f]{40}$/);
  assert.equal(unstaged.truncated, false);
  assert.equal(unstaged.change.path, 'f.txt');
  assert.equal((await sideDiff(repo, 'f.txt', 'staged')).diff, '');
  await stageFiles(repo, ['f.txt'], true);
  assert.equal((await sideDiff(repo, 'f.txt', 'unstaged')).diff, '');
  assert.equal((await sideDiff(repo, 'f.txt', 'staged')).diffId, unstaged.diffId);
  assert.deepEqual(await fileDiff(repo, 'f.txt'), { path: 'f.txt', diff: unstaged.diff, truncated: false });
  await assert.rejects(sideDiff(repo, 'f.txt', 'both'), /Unknown side/);
  await assert.rejects(sideDiff(repo, 'x', 'staged'), /not currently changed/);
  await assert.rejects(fileDiff(repo, '../x'), /outside the repository/);
});

test('files hg does not diff yet: new ones and those gone from disk', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { gone: 'a\nb', emptied: '' });
  fx.write(repo, { 'my new.txt': 'n1\nn2\n', tail: 'no newline', empty: '', bin: 'a\0b' });
  fs.rmSync(path.join(repo, 'gone'));
  fs.rmSync(path.join(repo, 'emptied'));
  assert.equal((await fileDiff(repo, 'my new.txt')).diff, 'diff --git a/my new.txt b/my new.txt\nnew file mode 100644\n--- /dev/null\n+++ b/my new.txt\n@@ -0,0 +1,2 @@\n+n1\n+n2\n');
  assert.match((await fileDiff(repo, 'tail')).diff, /@@ -0,0 \+1,1 @@\n\+no newline\n\\ No newline at end of file\n$/);
  assert.equal((await fileDiff(repo, 'empty')).diff, 'diff --git a/empty b/empty\nnew file mode 100644\n');
  assert.match((await fileDiff(repo, 'bin')).diff, /\nBinary files \/dev\/null and b\/bin differ\n$/);
  assert.equal((await fileDiff(repo, 'gone')).diff, 'diff --git a/gone b/gone\ndeleted file mode 100644\n--- a/gone\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n\\ No newline at end of file\n');
  assert.equal((await fileDiff(repo, 'emptied')).diff, 'diff --git a/emptied b/emptied\ndeleted file mode 100644\n');
});

test('a link and a program keep their mode', { skip: fx.skipPosix }, async (t) => {
  const repo = fx.makeRepo(t);
  fs.symlinkSync('f.txt', path.join(repo, 'link'));
  fs.writeFileSync(path.join(repo, 'run'), '#!/bin/sh\n', { mode: 0o755 });
  assert.match((await fileDiff(repo, 'link')).diff, /new file mode 120000\n[\s\S]*\+f\.txt\n\\ No newline/);
  assert.match((await fileDiff(repo, 'run')).diff, /new file mode 100755\n/);
});

test('a binary file hg tracks reads as git writes it', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { changed: 'a\0', removed: 'r\0' });
  fx.write(repo, { changed: 'b\0', added: 'n\0' });
  fx.hg(repo, ['add', 'added']);
  fx.hg(repo, ['remove', 'removed']);
  const diffOf = async (name) => (await fileDiff(repo, name)).diff;
  assert.equal(await diffOf('changed'), 'diff --git a/changed b/changed\nBinary files a/changed and b/changed differ\n');
  assert.equal(await diffOf('added'), 'diff --git a/added b/added\nnew file mode 100644\nBinary files /dev/null and b/added differ\n');
  assert.equal(await diffOf('removed'), 'diff --git a/removed b/removed\ndeleted file mode 100644\nBinary files a/removed and /dev/null differ\n');
  assert.equal(model.parseUnifiedDiff(await diffOf('changed')).binary, true);
});

test('a rename shows both names, a copy its source', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.hg(repo, ['copy', 'f.txt', 'copy.txt']);
  assert.match((await fileDiff(repo, 'copy.txt')).diff, /copy from f\.txt\ncopy to copy\.txt\n/);
  fx.hg(repo, ['forget', 'copy.txt']);
  fs.rmSync(path.join(repo, 'copy.txt'));
  fx.hg(repo, ['rename', 'f.txt', 'g.txt']);
  assert.match((await fileDiff(repo, 'g.txt')).diff, /rename from f\.txt\nrename to g\.txt\n/);
});

test('a conflicted file that reads as the parent has no diff', { skip: fx.skip }, async (t) => {
  const repo = fx.mergingRepo(t);
  assert.match((await fileDiff(repo, 'f.txt')).diff, /^\+<<<<<<< /m);
  fx.write(repo, { 'f.txt': '3\n' });
  assert.equal((await fileDiff(repo, 'f.txt')).diff, '');
});

test('a long diff is cut', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { big: `${'x'.repeat(99)}\n`.repeat(4000) });
  const { diff, truncated } = await fileDiff(repo, 'big');
  assert.equal(truncated, true);
  assert.ok(diff.length < 263_000);
  assert.ok(diff.endsWith('\n\n… diff truncated by Axiboard …\n'));
});

test('the chosen files in the records of git', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t, { mod: '1\n2\n', gone: 'g\n', old: 'moved\nfile\n', bin: 'a\0', left: 'l\n' });
  assert.deepEqual(await readStagedChanges(repo), { nameStatus: '', numstat: '', diff: '' });
  fx.write(repo, { mod: '1\nb\nc\n', new: 'n\n', bin: 'b\0', left: 'changed\n' });
  fs.rmSync(path.join(repo, 'gone'));
  fx.hg(repo, ['rename', 'old', 'renamed']);
  await stageFiles(repo, ['mod', 'gone', 'renamed', 'bin', 'new'], true);
  const staged = await readStagedChanges(repo);
  assert.equal(staged.nameStatus, 'M\0bin\0M\0mod\0R100\0old\0renamed\0D\0gone\0A\0new\0');
  assert.equal(staged.numstat, '-\t-\tbin\x002\t1\tmod\x000\t0\t\0old\0renamed\x000\t1\tgone\x001\t0\tnew\0');
  assert.match(staged.diff, /^diff --git a\/mod b\/mod$/m);
  assert.match(staged.diff, /^diff --git a\/new b\/new$/m);
  assert.doesNotMatch(staged.diff, /left/);
});

test('chosen files whose diff is too long give their names and no text', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { huge: `${'x'.repeat(1023)}\n`.repeat(17 * 1024), 'f.txt': 'changed\n' });
  fx.hg(repo, ['add', 'huge']);
  await stageFiles(repo, ['huge', 'f.txt'], true);
  const staged = await readStagedChanges(repo);
  assert.equal(staged.diff, '');
  assert.equal(staged.nameStatus, 'M\0f.txt\0A\0huge\0');
  assert.match(staged.numstat, /^0\t0\tf\.txt\0\d+\t0\thuge\0$/);
});

test('of a diff longer than the room of hg, what had come is shown, cut', { skip: fx.skip }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { huge: `${'x'.repeat(1023)}\n`.repeat(17 * 1024) });
  fx.hg(repo, ['add', 'huge']);
  const { diff, truncated } = await fileDiff(repo, 'huge');
  assert.equal(truncated, true);
  assert.match(diff, /^diff --git a\/huge b\/huge\n[\s\S]*\n… diff truncated by Axiboard …\n$/);
});

test('a diff that fails for another reason is an error', { skip: fx.skipPosix }, async (t) => {
  const repo = fx.makeRepo(t);
  fx.write(repo, { 'f.txt': 'changed\n' });
  await stageFiles(repo, null, true);
  fx.fakeHg(t, 'case "$*" in *" diff "*) echo "abort: broken" >&2; exit 255;; esac\nexec "$REAL_HG" "$@"');
  await assert.rejects(readStagedChanges(repo), { message: 'broken' });
  await assert.rejects(fileDiff(repo, 'f.txt'), { message: 'broken' });
});
