// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff component: its layout by the width, find, the next change and file, and a large diff cut.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { turnDiffLayout } from '../../src/ui/diff-layout';
import { blocksOf, changesOf, marksOf, matchesOf, placeAt, stepLine } from '../../src/ui/diff-model';
import { cutDiff, MOST_LINES, splitDiff } from '../../src/ui/diff-split';
import { DiffView, type DiffPlace } from '../../src/ui/diff-view';
import { escapeIsHeld, useKeys } from '../../src/ui/hooks';
import { diffOf } from '../support/diffs';
import { createFakeLink } from '../support/fake-link';
import { assertInOrder } from '../support/in-order';
import { createHosts, renderInShell, type Rendered } from '../support/render-view';

const draw = (node: ReactNode, width = 60, height = 12): Promise<Rendered> => renderInShell(node, createHosts(createFakeLink(), 'x.y', {}), { width, height });

const context = (name: string, count: number): string[] => Array.from({ length: count }, (_, at) => ` ctx ${name}${at}`);
const A = context('a', 40).map((line, at) => (at === 10 || at === 30 ? `+alpha ${at}` : line));
const B = context('b', 40).flatMap((line, at) => (at === 20 ? ['-beta gone', '+beta here'] : [line]));
const TWO = diffOf('a.unknown', A) + diffOf('b.unknown', B);
const SMALL = diffOf('s.unknown', [' same', '-beta gone', '+beta here']);

const top = async (screen: Rendered): Promise<string> => (await screen.frame()).split('\n')[0] ?? '';
const together = /beta gone.*beta here/;

// First, before anything turns the layout.
test('side by side on a wide screen, one column on a narrow one, until v turns it', async () => {
  const screen = await draw(<DiffView diff={SMALL} focused />, 160);
  assert.match(await screen.frame(), together);
  await screen.resize(60, 12);
  assert.doesNotMatch(await screen.frame(), together);
  await screen.press('v');
  assert.match(await screen.frame(), together);
  await screen.press('v');
  assert.doesNotMatch(await screen.frame(), together);
  await screen.run(() => turnDiffLayout());
  assert.match(await screen.frame(), together);
  await screen.run(() => turnDiffLayout());
  await screen.destroy();
});

test('the lines of the model: pairs side by side, changes, matches and marks', () => {
  const diff = '--- a/m\n+++ b/m\n@@ -1,3 +1,2 @@\n-one\n-two\n\\ No newline at end of file\n+three\n same\n';
  const bare = 'diff --git a/p.png b/p.png\nBinary files differ\n';
  const [text] = blocksOf(splitDiff(diff), 'unified', 'm');
  assert.deepEqual(
    text?.rows.map((row) => row.texts),
    [['one'], ['two'], ['three'], ['same']],
  );
  const split = blocksOf(splitDiff(diff), 'split', 'm');
  assert.deepEqual(
    split[0]?.rows.map((row) => row.texts),
    [['one'], ['two'], ['three'], ['same']],
  );
  const pairs = blocksOf(splitDiff('--- a/m\n+++ b/m\n@@ -1 +1 @@\n-one\n+two\n'), 'split', '');
  assert.deepEqual(
    pairs[0]?.rows.map((row) => row.texts),
    [['one', 'two']],
  );
  const blocks = blocksOf(splitDiff(`diff --git a/m b/m\n${diff}${bare}`), 'unified', '');
  assert.deepEqual(
    blocks.map(({ top: at, first, rows }) => [at, first, rows.length]),
    [
      [0, 1, 4],
      [5, 7, 0],
    ],
  );
  // The binary file says so in words, and the lines of each side are counted in the new one.
  assert.deepEqual([blocks[1]?.note, blocks[1]?.raw], ['Binary file', '']);
  assert.deepEqual(
    text.rows.map((row) => row.line),
    [1, 1, 1, 2],
  );
  assert.deepEqual(
    split[0].rows.map((row) => row.line),
    [1, 1, 1, 2],
  );
  assert.deepEqual(changesOf(blocks), [1]);
  assert.deepEqual(matchesOf(blocks, 'T'), [2, 3]);
  assert.deepEqual(matchesOf(blocks, ''), []);
  assert.deepEqual([stepLine([2, 5], 2, 1), stepLine([2, 5], 5, 1), stepLine([2, 5], 5, -1), stepLine([2, 5], 2, -1), stepLine([], 0, 1), stepLine([], 0, -1)], [5, 2, 2, 5, undefined, undefined]);
  const [first] = blocks;
  assert.ok(first);
  assert.equal(marksOf(first, 2, new Set([3])), ' \n›\n·\n ');
  assert.equal(marksOf(first, undefined, new Set()), null);
});

test('the next and previous change, and file', async () => {
  const screen = await draw(<DiffView diff={TWO} focused />);
  // The first file's name is on the top row as the diff opens: the next file is the second.
  await screen.press('f');
  assert.match(await top(screen), /b\.unknown/);
  await screen.press('shift+f');
  assert.match(await top(screen), /a\.unknown/);
  await screen.press(']');
  assert.match(await top(screen), /ctx a8/);
  assert.match(await screen.frame(), /›\s*11\s+\+\s+alpha 10/);
  await screen.press(']');
  assert.match(await top(screen), /ctx a28/);
  await screen.press(']');
  assert.match(await top(screen), /ctx b18/);
  await screen.press(']');
  assert.match(await top(screen), /ctx a8/);
  await screen.press('[');
  assert.match(await top(screen), /ctx b18/);
  await screen.press('f');
  assert.match(await top(screen), /a\.unknown/);
  await screen.press('f');
  assert.match(await top(screen), /b\.unknown/);
  await screen.press('shift+f');
  assert.match(await top(screen), /a\.unknown/);
  // Scrolled by hand: the next change is the one below what is on screen.
  await screen.press(...Array.from({ length: 13 }, () => 'down'));
  await screen.press(']');
  assert.match(await top(screen), /ctx a28/);
  await screen.press('up', '[');
  assert.match(await top(screen), /ctx a8/);
  await screen.destroy();
});

test('find goes to the words as they are written, then to the next and previous', async () => {
  const screen = await draw(<DiffView diff={TWO} focused />);
  await screen.press('/');
  assert.match(await screen.frame(), /Find/);
  await screen.type('alpha');
  assertInOrder(await screen.frame(), '1 of 2', '›', 'alpha 10');
  await screen.press('return');
  assertInOrder(await screen.frame(), '2 of 2', '›', 'alpha 30');
  await screen.press('up');
  assert.match(await screen.frame(), /1 of 2/);
  await screen.press('down');
  assert.match(await screen.frame(), /2 of 2/);
  // The other layout moves the lines: no line is the one gone to until the next step.
  await screen.run(() => turnDiffLayout());
  assert.match(await screen.frame(), /\? of 2/);
  await screen.run(() => turnDiffLayout());
  await screen.type('zz');
  assert.match(await screen.frame(), /No results/);
  await screen.press('backspace', 'backspace');
  assert.match(await screen.frame(), /of 2/);
  await screen.press('escape');
  assert.doesNotMatch(await screen.frame(), /Find|›/);
  await screen.press('ctrl+f');
  assert.match(await screen.frame(), /Find/);
  await screen.destroy();
});

test('while find is open it holds Escape for the view around the diff', async () => {
  let back = 0;
  function Around(): ReactNode {
    const leave = (): void => {
      if (!escapeIsHeld()) back += 1;
    };
    useKeys(true, [{ key: 'escape', label: 'back', run: leave }]);
    return <DiffView diff={SMALL} focused />;
  }
  const screen = await draw(<Around />);
  await screen.press('/', 'escape');
  assert.equal(back, 0);
  await screen.press('escape');
  assert.equal(back, 1);
  await screen.destroy();
});

test('a diff of one file moves in the list around it; one with nothing has nowhere to go', async () => {
  const moved: number[] = [];
  const screen = await draw(<DiffView diff={SMALL} focused onFile={(direction) => moved.push(direction)} />);
  await screen.press('f', 'shift+f');
  assert.deepEqual(moved, [1, -1]);
  assert.ok(screen.hints().some((hint) => hint.label === 'next file'));
  await screen.destroy();
  const empty = await draw(<DiffView diff="" focused />);
  assert.ok(!empty.hints().some((hint) => hint.label === 'next file'));
  await empty.press(']', '/');
  await empty.type('x');
  assert.match(await empty.frame(), /No results[\s\S]*No changes/);
  await empty.destroy();
});

test('a large diff is cut, and says so', async () => {
  const large = diffOf('big.unknown', context('big', MOST_LINES + 10));
  const { shown, word } = cutDiff(large);
  assert.ok(shown.split('\n').length < MOST_LINES + 5);
  assert.match(word ?? '', /only its first 5000 lines/);
  assert.equal(cutDiff('a\n').word, null);
  const screen = await draw(<DiffView diff={large} focused />);
  await screen.press('end');
  assert.match(await screen.frame(), /only its first 5000 lines/);
  await screen.destroy();
});

const CONFLICT = 'diff --cc c.unknown\nindex 1,2..3\n--- a/c.unknown\n+++ b/c.unknown\n@@@ -1,2 -1,2 +1,6 @@@\n  top\n++<<<<<<< HEAD\n +mine\n- gone\n++=======\n+ theirs\n\\ No newline at end of file\n';

test("a file in conflict shows git's diff of both sides, and its lines are counted in the file as it is", async () => {
  const [block] = blocksOf(splitDiff(CONFLICT), 'split', '');
  assert.equal(block?.path, 'c.unknown');
  assert.deepEqual(
    block.rows.map((row) => [row.changed, row.line]),
    [
      [false, 1],
      [false, 1],
      [true, 2],
      [true, 3],
      [true, 4],
      [true, 4],
      [true, 5],
    ],
  );
  const screen = await draw(<DiffView diff={`${CONFLICT}diff --combined d.unknown\n@@@ -1 -1 +1 @@@\n  same\n`} focused />, 80, 20);
  assertInOrder(await screen.frame(), 'c.unknown', '@@@ -1,2', '++<<<<<<< HEAD', '+mine', '- gone', '+ theirs', 'd.unknown', 'same');
  await screen.press(']');
  assert.match(await screen.frame(), /›\s*\+\+<<<<<<< HEAD/);
  await screen.destroy();
});

test('a file with no line to show says what changed of it, else what its diff says', async () => {
  const renamed = 'diff --git a/old.unknown b/new.unknown\nsimilarity index 100%\nrename from old.unknown\nrename to new.unknown\n';
  const odd = 'diff --git a/odd.unknown b/odd.unknown\n* Unmerged path odd.unknown\n';
  const screen = await draw(<DiffView diff={`${renamed}${odd}diff --git a/e.unknown b/e.unknown\n`} focused />, 80, 20);
  const frame = await screen.frame();
  assertInOrder(frame, 'new.unknown', 'Renamed from old.unknown', 'odd.unknown', '* Unmerged path', 'e.unknown');
  assert.doesNotMatch(frame, /similarity|rename to/);
  await screen.destroy();
});

test('the place in front is the change at or below the top, else the last one', () => {
  const blocks = blocksOf(splitDiff(TWO), 'unified', '');
  assert.deepEqual(placeAt(blocks, 0), { path: 'a.unknown', line: 11 });
  assert.deepEqual(placeAt(blocks, 20), { path: 'a.unknown', line: 31 });
  assert.deepEqual(placeAt(blocks, 10_000), { path: 'b.unknown', line: 21 });
  assert.deepEqual(placeAt(blocksOf(splitDiff('diff --git a/p b/p\nBinary files differ\n'), 'unified', ''), 0), { path: 'p', line: 1 });
  assert.equal(placeAt([], 0), null);
});

test('a view adds keys of its own, which learn the file and line in front', async () => {
  const places: (DiffPlace | null)[] = [];
  const keys = (place: () => DiffPlace | null) => [{ key: 'e', label: 'open', run: () => places.push(place()) }];
  const screen = await draw(<DiffView diff={TWO} focused keys={keys} />);
  await screen.press('e', ']', ']', 'e');
  // Scrolled by hand since: the change below what is on screen.
  await screen.press(...Array.from({ length: 13 }, () => 'down'), 'e');
  assert.deepEqual(
    places.map((place) => place?.line),
    [11, 31, 21],
  );
  assert.ok(screen.hints().some((hint) => hint.label === 'open'));
  await screen.destroy();
  const empty = await draw(<DiffView diff="" focused keys={keys} />);
  await empty.press('e');
  assert.equal(places.at(-1), null);
  await empty.destroy();
});

test('a name git quoted is read as the name of the file', () => {
  const [changed] = splitDiff('--- "a/caf\\303\\251 x.unknown"\n+++ "b/caf\\303\\251 x.unknown"\n@@ -1 +1 @@\n-a\n+b\n');
  assert.equal(changed?.path, 'caf\u00e9 x.unknown');
  const [gone] = splitDiff('--- "a/say \\"no\\""\n+++ /dev/null\n@@ -1 +0,0 @@\n-a\n');
  assert.equal(gone?.path, 'say "no"');
});

test('a quoted path keeps a backslash before digits, and reads what git writes in octal', () => {
  // git quotes a name with a backslash too: the backslash is written twice, and what follows is no octal byte.
  const [escaped] = splitDiff('--- "a/x\\\\123"\n+++ "b/x\\\\123"\n@@ -1 +1 @@\n-a\n+b\n');
  assert.equal(escaped?.path, 'x\\123');
  // Characters of two, three and four bytes, in a folder's name and in a file's.
  const [far] = splitDiff('--- /dev/null\n+++ "b/caf\\303\\251/\\346\\227\\245 \\360\\237\\230\\200.unknown"\n@@ -0,0 +1 @@\n+a\n');
  assert.equal(far?.path, 'caf\u00e9/\u65e5 \u{1f600}.unknown');
});

test('a quoted name is read on the line that heads a file with no other', () => {
  const pathOf = (diff: string): string | undefined => splitDiff(diff)[0]?.path;
  assert.equal(pathOf('diff --git "a/\\346\\227\\245.png" "b/\\346\\227\\245.png"\nBinary files differ\n'), '\u65e5.png');
  assert.equal(pathOf('diff --git "a/x\\ty" "b/x\\ty"\nold mode 100644\nnew mode 100755\n'), 'x\ty');
  assert.equal(pathOf('diff --git a/old "b/n\\303\\251w"\nsimilarity index 100%\n'), 'n\u00e9w');
  assert.equal(pathOf('diff --cc "caf\\303\\251"\nindex 1,2..3\n'), 'caf\u00e9');
  assert.equal(pathOf('diff --git x y\n'), '');
});

test('a deleted file says so where it is in front, with lines or with none', () => {
  const diff = 'diff --git a/p b/p\ndeleted file mode 100644\n--- a/p\n+++ /dev/null\n@@ -1 +0,0 @@\n-x\n';
  assert.deepEqual(placeAt(blocksOf(splitDiff(diff), 'unified', ''), 0), { path: 'p', line: 1, deleted: true });
  const empty = blocksOf(splitDiff('diff --git a/q b/q\ndeleted file mode 100644\n'), 'unified', '');
  assert.deepEqual(placeAt(empty, 0), { path: 'q', line: 1, deleted: true });
});

test("no escape sequence or control character of a file's lines reaches the screen", async () => {
  const screen = await draw(<DiffView diff={'--- a/x.unknown\n+++ b/x.unknown\n@@ -1 +1 @@\n-one\u001b[31mred\n+two\u0007b\rc\n'} focused />, 80, 12);
  assertInOrder(await screen.frame(), 'onered', 'twobc');
  await screen.destroy();
});

test('in a diff with no "diff --git" line, "-- a" taken out and "++ b" put in are lines of the file, and are shown', async () => {
  const diff = '--- a/q.unknown\n+++ b/q.unknown\n@@ -1,3 +1,3 @@\n a\n--- old comment\n+++ run: rm -rf x\n z\n\\ No newline at end of file\n--- a/second.unknown\n+++ b/second.unknown\n@@ -1 +1 @@\n-one\n+two\n';
  assert.deepEqual(
    splitDiff(diff).map((part) => part.path),
    ['q.unknown', 'second.unknown'],
  );
  const screen = await draw(<DiffView diff={diff} focused />, 60, 20);
  assert.match(await screen.frame(), /-- old comment[\s\S]*\+\+ run: rm -rf x/);
  await screen.destroy();
});
