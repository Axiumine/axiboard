// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// shared/src/git-diff-model.ts, loaded from its source: a unified diff read
// into hunks and lines, and the patch of the lines picked from it.
const test = require('node:test');
const assert = require('node:assert/strict');
const G = require('../shared/src/git-diff-model.ts');

const diff = (...lines) => lines.join('\n');
const NO_EOL = '\\ No newline at end of file';

const modify = diff('diff --git a/f.txt b/f.txt', 'index 111..222 100644', '--- a/f.txt', '+++ b/f.txt', '@@ -1,5 +1,5 @@ function foo', ' one', '-two', '+TWO', ' three', '', '-four', '+FOUR', NO_EOL, '');
const added = diff('diff --git a/n.txt b/n.txt', 'new file mode 100644', 'index 0000000..1111111', '--- /dev/null', '+++ b/n.txt', '@@ -0,0 +1,2 @@', '+a', '+b', '');
const removed = diff('diff --git a/d.txt b/d.txt', 'deleted file mode 100644', 'index 1111111..0000000', '--- "a/d x.txt"', '+++ /dev/null', '@@ -1,2 +0,0 @@', '-a', '-b', '');
const twoHunks = diff('diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,3 +1,3 @@ s1', ' a', '-b', '+B', ' c', '@@ -10,2 +10,3 @@', '-x', ' y', '+z', '+w');

test('a diff is read into hunks whose lines have their old and new numbers', () => {
  const parsed = G.parseUnifiedDiff(modify);
  assert.equal(parsed.hunks.length, 1);
  const hunk = parsed.hunks[0];
  assert.deepEqual([hunk.index, hunk.oldStart, hunk.oldCount, hunk.newStart, hunk.newCount, hunk.section], [4, 1, 5, 1, 5, 'function foo']);
  assert.deepEqual(
    hunk.lines.map((l) => [l.index, l.kind, l.text, l.oldLine, l.newLine]),
    [
      [5, 'context', 'one', 1, 1],
      [6, 'remove', 'two', 2, null],
      [7, 'add', 'TWO', null, 2],
      [8, 'context', 'three', 3, 3],
      [9, 'context', '', 4, 4],
      [10, 'remove', 'four', 5, null],
      [11, 'add', 'FOUR', null, 5],
      [12, 'eof', NO_EOL, null, null],
    ],
  );
  assert.deepEqual(parsed.header, [0, 1, 2, 3]);
  assert.equal(parsed.files, 1);
  assert.deepEqual(G.changedLineIndices(parsed), [6, 7, 10, 11]);
});

test('empty or missing text is a diff with no hunks, and the counts of a hunk default to one', () => {
  for (const text of ['', null, undefined]) {
    const parsed = G.parseUnifiedDiff(text);
    assert.deepEqual([parsed.hunks.length, parsed.header.length, parsed.files], [0, 0, 0]);
  }
  const one = G.parseUnifiedDiff('@@ -3 +4 @@\n-a\n+b');
  assert.deepEqual([one.hunks[0].oldCount, one.hunks[0].newCount, one.hunks[0].section], [1, 1, '']);
});

test('the header lines tell a new file, a deleted one, a rename, a mode change, a binary and a merge conflict', () => {
  const read = (...lines) => G.parseUnifiedDiff(lines.join('\n'));
  assert.equal(G.parseUnifiedDiff(added).isNew, true);
  assert.equal(G.parseUnifiedDiff(removed).isDeleted, true);
  assert.equal(read('diff --git a/a b/b', 'similarity index 90%', 'rename from a', 'rename to b').isRename, true);
  assert.equal(read('diff --git a/a b/b', 'copy from a', 'copy to b').isRename, true);
  assert.equal(read('diff --git a/a b/a', 'old mode 100644', 'new mode 100755').hasModeChange, true);
  assert.equal(read('diff --git a/a b/a', 'Binary files a/a and b/a differ').binary, true);
  assert.equal(read('diff --git a/a b/a', 'GIT binary patch', 'literal 5').binary, true);
  assert.equal(read('diff --cc f', 'index 1,2..3').combined, true);
  assert.equal(read('diff --combined f').combined, true);
  assert.equal(read('diff --combined f').files, 1);
  assert.equal(read('diff --git a/a b/a').combined, undefined);
});

test('a hunk shorter than its header ends at the next line that does not belong to it', () => {
  const parsed = G.parseUnifiedDiff(diff('diff --git a/f b/f', '--- a/f', '+++ b/f', '@@ -1,3 +1,3 @@', ' a', '-b', 'diff --git a/g b/g', '--- a/g', '+++ b/g', '@@ -1 +1 @@', '-q', '+r'));
  assert.equal(parsed.files, 2);
  assert.deepEqual(
    parsed.hunks.map((h) => [h.index, h.lines.map((l) => l.kind)]),
    [
      [3, ['context', 'remove']],
      [9, ['remove', 'add']],
    ],
  );
  assert.deepEqual(parsed.header, [0, 1, 2, 6, 7, 8]);
  // A removed line past the old side's count is not part of the hunk.
  const extra = G.parseUnifiedDiff(diff('@@ -1,1 +1,2 @@', '-a', '-b', '+c', '+d'));
  assert.deepEqual(
    extra.hunks[0].lines.map((l) => l.kind),
    ['remove'],
  );
  assert.deepEqual(extra.header, [2, 3, 4]);
});

test('only the lines of one hunk are listed when a hunk is named', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.deepEqual(G.changedLineIndices(parsed, 1), [9, 11, 12]);
  assert.deepEqual(G.changedLineIndices(parsed, 0), [5, 6]);
  assert.deepEqual(G.changedLineIndices(parsed, 9), []);
});

test('lines are picked on their own only for a plain diff of one file with hunks', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.equal(G.canPickLines(parsed), true);
  assert.equal(G.canPickLines(null), false);
  assert.equal(G.canPickLines(undefined), false);
  assert.equal(G.canPickLines(G.parseUnifiedDiff('')), false);
  assert.equal(G.canPickLines({ ...parsed, binary: true }), false);
  assert.equal(G.canPickLines({ ...parsed, combined: true }), false);
  assert.equal(G.canPickLines({ ...parsed, isRename: true }), false);
  assert.equal(G.canPickLines({ ...parsed, hasModeChange: true }), false);
  assert.equal(G.canPickLines({ ...parsed, files: 2 }), false);
});

test('lines take comments wherever they can be told apart, renames and mode changes too, but not in a submodule or a conflict', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.equal(G.canCommentLines(parsed), true);
  assert.equal(G.canCommentLines({ ...parsed, isRename: true, hasModeChange: true }), true);
  for (const none of [null, undefined, G.parseUnifiedDiff('')]) assert.equal(G.canCommentLines(none), false);
  for (const change of [{ binary: true }, { combined: true }, { files: 2 }]) assert.equal(G.canCommentLines({ ...parsed, ...change }), false);
  const submodule = (...header) => G.parseUnifiedDiff(diff('diff --git a/lib b/lib', ...header, '--- a/lib', '+++ b/lib', '@@ -1 +1 @@', '-Subproject commit 1', '+Subproject commit 2', ''));
  assert.equal(G.canCommentLines(submodule('index 111..222 160000')), false);
  assert.equal(G.canCommentLines(submodule('new file mode 160000', 'index 000..222')), false);
  assert.equal(G.canCommentLines(submodule('index 111..222 100644')), true);
});

test('a patch with nothing picked is null, and picks may come as an array, a set or nothing', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.equal(G.buildPartialPatch(parsed, []), null);
  assert.equal(G.buildPartialPatch(parsed, null), null);
  assert.equal(G.buildPartialPatch(parsed, undefined), null);
  assert.equal(G.buildPartialPatch(parsed, new Set([0, 1, 2])), null);
  assert.equal(G.buildPartialPatch(parsed, new Set([5])), G.buildPartialPatch(parsed, [5]));
});

test('applied forward, a removed line left out is kept and an added one is dropped', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.equal(G.buildPartialPatch(parsed, [5]), 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,3 +1,2 @@ s1\n a\n-b\n c\n');
  assert.equal(G.buildPartialPatch(parsed, [6, 12]), 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,3 +1,4 @@ s1\n a\n b\n+B\n c\n@@ -10,2 +11,3 @@\n x\n y\n+w\n');
});

test('applied in reverse, an added line left out is kept and a removed one is dropped', () => {
  const parsed = G.parseUnifiedDiff(twoHunks);
  assert.equal(G.buildPartialPatch(parsed, [11], { reverse: true }), 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -10,2 +10,3 @@\n y\n+z\n w\n');
  assert.equal(G.buildPartialPatch(parsed, [5], { reverse: true }), 'diff --git a/f b/f\n--- a/f\n+++ b/f\n@@ -1,4 +1,3 @@ s1\n a\n-b\n B\n c\n');
});

test('the note about the end of the file stays with a line that was kept', () => {
  const parsed = G.parseUnifiedDiff(modify);
  assert.equal(G.buildPartialPatch(parsed, [6, 7, 10, 11]), `diff --git a/f.txt b/f.txt\n--- a/f.txt\n+++ b/f.txt\n@@ -1,5 +1,5 @@ function foo\n one\n-two\n+TWO\n three\n \n-four\n+FOUR\n${NO_EOL}\n`);
  assert.equal(G.buildPartialPatch(parsed, [11], { reverse: true }), `diff --git a/f.txt b/f.txt\n--- a/f.txt\n+++ b/f.txt\n@@ -1,4 +1,5 @@ function foo\n one\n TWO\n three\n \n+FOUR\n${NO_EOL}\n`);
  const both = G.parseUnifiedDiff(diff('@@ -1 +1 @@', '-a', NO_EOL, '+b', NO_EOL));
  assert.deepEqual(
    both.hunks[0].lines.map((l) => l.kind),
    ['remove', 'eof', 'add', 'eof'],
  );
  assert.equal(G.buildPartialPatch(both, [1]), `@@ -1,1 +0,0 @@\n-a\n${NO_EOL}\n`);
  // The line left out is followed by the added one: it gets a line end there, or git would glue the two.
  assert.equal(G.buildPartialPatch(both, [3]), `@@ -1,1 +1,2 @@\n-a\n${NO_EOL}\n+a\n+b\n${NO_EOL}\n`);
});

test('the end a line is given is the one the lines before it in its file have', () => {
  const crlf = G.parseUnifiedDiff(diff('@@ -1,2 +1,2 @@', ' a\r', '-b', NO_EOL, '+c', NO_EOL));
  assert.equal(G.buildPartialPatch(crlf, [4]), `@@ -1,2 +1,3 @@\n a\r\n-b\n${NO_EOL}\n+b\r\n+c\n${NO_EOL}\n`);
  // Put back before one that stays, it is given the end its own file has, not the other's.
  assert.equal(G.buildPartialPatch(crlf, [2], { reverse: true }), `@@ -1,3 +1,2 @@\n a\r\n-b\r\n c\n${NO_EOL}\n`);
  // A line of its own kind before it says it as one that stays does.
  const gone = G.parseUnifiedDiff(diff('@@ -1,2 +1 @@', '-a\r', '-b', NO_EOL, '+c'));
  assert.equal(G.buildPartialPatch(gone, [4]), `@@ -1,2 +1,3 @@\n a\r\n-b\n${NO_EOL}\n+b\r\n+c\n`);
  // A carriage return that is there already is not doubled.
  const lone = G.parseUnifiedDiff(diff('@@ -1 +1 @@', '-a\r', NO_EOL, '+b'));
  assert.equal(G.buildPartialPatch(lone, [3]), `@@ -1,1 +1,2 @@\n-a\r\n${NO_EOL}\n+a\r\n+b\n`);
});

test('a new file staged in part is created with the lines picked, and unstaged in part it is changed', () => {
  const parsed = G.parseUnifiedDiff(added);
  assert.equal(G.buildPartialPatch(parsed, [6]), 'diff --git a/n.txt b/n.txt\nnew file mode 100644\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,1 @@\n+a\n');
  assert.equal(G.buildPartialPatch(parsed, [6, 7]), 'diff --git a/n.txt b/n.txt\nnew file mode 100644\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n');
  assert.equal(G.buildPartialPatch(parsed, [6, 7], { reverse: true }), 'diff --git a/n.txt b/n.txt\nnew file mode 100644\n--- /dev/null\n+++ b/n.txt\n@@ -0,0 +1,2 @@\n+a\n+b\n');
  assert.equal(G.buildPartialPatch(parsed, [6], { reverse: true }), 'diff --git a/n.txt b/n.txt\n--- a/n.txt\n+++ b/n.txt\n@@ -1,1 +1,2 @@\n+a\n b\n');
});

test('a deleted file kept in part is changed, not deleted, and a quoted path keeps its quotes', () => {
  const parsed = G.parseUnifiedDiff(removed);
  assert.equal(G.buildPartialPatch(parsed, [6]), 'diff --git a/d.txt b/d.txt\n--- "a/d x.txt"\n+++ "b/d x.txt"\n@@ -1,2 +1,1 @@\n-a\n b\n');
  assert.equal(G.buildPartialPatch(parsed, [6, 7]), 'diff --git a/d.txt b/d.txt\ndeleted file mode 100644\n--- "a/d x.txt"\n+++ /dev/null\n@@ -1,2 +0,0 @@\n-a\n-b\n');
  assert.equal(G.buildPartialPatch(parsed, [6], { reverse: true }), 'diff --git a/d.txt b/d.txt\ndeleted file mode 100644\n--- "a/d x.txt"\n+++ /dev/null\n@@ -1,1 +0,0 @@\n-a\n');
  const quotedNew = G.parseUnifiedDiff(diff('diff --git a/n.txt b/n.txt', 'new file mode 100644', '--- /dev/null', '+++ "b/n x.txt"', '@@ -0,0 +1,2 @@', '+a', '+b'));
  assert.equal(G.buildPartialPatch(quotedNew, [5], { reverse: true }), 'diff --git a/n.txt b/n.txt\n--- "a/n x.txt"\n+++ "b/n x.txt"\n@@ -1,1 +1,2 @@\n+a\n b\n');
});
