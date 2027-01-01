// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The diff component: its layout by the width, find, the next change and file, and a large diff cut.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { ReactNode } from 'react';
import { turnDiffLayout } from '../../src/ui/diff-layout';
import { blocksOf, changesOf, marksOf, matchesOf, stepLine } from '../../src/ui/diff-model';
import { cutDiff, MOST_LINES, splitDiff } from '../../src/ui/diff-split';
import { DiffView } from '../../src/ui/diff-view';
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
      [5, 6, 0],
    ],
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
