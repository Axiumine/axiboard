// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of a real embedded terminal: reading it as lines, scrolling it and marking a piece of it.
import assert from 'node:assert/strict';
import { afterEach, test } from 'node:test';
import { EmbeddedTerminalRenderable } from '@opentui/core';
import { createTestRenderer } from '@opentui/core/testing';
import { screenOf, type Cell, type TerminalScreen } from '../../src/ui/terminal-screen';
import { indexAt, linesInSight, markSpan, MOST_ROWS, placeOf, readLines, reveal, scroll, showFrom, topOf, type Line } from '../../src/views/terminal/scrollback';

const LONG = 'https://example.com/a/very/long/path/that/wraps/here end';
const numbered = (from: number, to: number): string => Array.from({ length: to - from + 1 }, (_one, at) => `line ${from + at}`).join('\r\n');

const open: (() => void)[] = [];
afterEach(() => {
  for (const close of open.splice(0)) close();
});

async function terminal(text: string) {
  const setup = await createTestRenderer({ width: 20, height: 6 });
  open.push(() => setup.renderer.destroy());
  const made = new EmbeddedTerminalRenderable(setup.renderer.root.ctx, { width: 20, height: 6, maxScrollback: 1 << 20 });
  setup.renderer.root.add(made);
  await setup.renderOnce();
  made.write(text);
  const screen = screenOf(made) ?? assert.fail('no history');
  return { made, screen };
}

/** 30 numbered lines, a wrapped address over three rows and a line with wide characters: 34 rows, 28 above. */
const full = () => terminal(`${numbered(1, 30)}\r\n${LONG}\r\nbold wide 你好 x`);

const lineOf = (lines: readonly Line[], start: string): Line => lines.find((line) => line.text.startsWith(start)) ?? assert.fail(`no line ${start}`);

/** What markSpan asks the screen to mark. */
function marking(screen: TerminalScreen) {
  const marked: [Cell, Cell][] = [];
  const mark: TerminalScreen['mark'] = (from, to) => {
    marked.push([from, to]);
  };
  const spied: TerminalScreen = { ...screen, mark };
  return { spied, marked };
}

test('a line wrapped over rows is one line, and what is on screen stays', async () => {
  const { screen } = await full();
  assert.deepEqual(screen.position(), { offset: 0, total: 34, visible: 6 });
  assert.equal(screen.cols(), 20);
  scroll(screen, 'line-up');
  const lines = readLines(screen);
  assert.equal(screen.position().offset, 1);
  assert.equal(lines.length, 32);
  const long = lineOf(lines, 'https');
  assert.deepEqual([long.row, long.parts.length, long.text], [30, 3, LONG]);
  // A range that ends inside a wrapped line gives the part it holds.
  assert.deepEqual(readLines(screen, 30, 30), [{ row: 30, parts: ['https://example.com/'], text: 'https://example.com/' }]);
});

test('the lines in sight start with the one that reaches the first row', async () => {
  const { screen } = await full();
  assert.deepEqual(
    linesInSight(screen).map((line) => line.row),
    [28, 29, 30, 33],
  );
  // Row 31 first: the address starts above it.
  showFrom(screen, 31);
  assert.equal(topOf(screen), 28);
});

test('the keys scroll by a line, a page less one row, and to the ends', async () => {
  const { screen } = await full();
  assert.deepEqual(
    (['page-up', 'line-up', 'top', 'line-down', 'page-down', 'bottom'] as const).map((motion) => scroll(screen, motion)),
    [5, 6, 28, 27, 22, 0],
  );
});

test('a row out of sight comes to the middle, one in sight stays', async () => {
  const { screen } = await full();
  reveal(screen, 10);
  assert.equal(topOf(screen), 7);
  reveal(screen, 12);
  assert.equal(topOf(screen), 7);
  reveal(screen, 33);
  assert.equal(topOf(screen), 28);
});

test('the row of a character, and the character drawn in a cell', async () => {
  const { screen } = await full();
  const lines = readLines(screen);
  const long = lineOf(lines, 'https');
  assert.deepEqual(
    [placeOf(long, 0), placeOf(long, 25), placeOf(long, LONG.length - 1)],
    [
      { row: 30, at: 0 },
      { row: 31, at: 5 },
      { row: 32, at: LONG.length - 41 },
    ],
  );
  assert.equal(indexAt(screen, lineOf(lines, 'line 29'), { x: 3, y: 0 }), 3);
  // Past the text, and outside the line's rows.
  assert.equal(indexAt(screen, lineOf(lines, 'line 29'), { x: 15, y: 0 }), -1);
  assert.equal(indexAt(screen, lineOf(lines, 'line 29'), { x: 3, y: 1 }), -1);
  assert.equal(indexAt(screen, long, { x: 3, y: 0 }), -1);
  assert.equal(indexAt(screen, long, { x: 2, y: 3 }), 22);
  // A wide character takes two cells.
  const wide = lineOf(lines, 'bold');
  assert.equal(indexAt(screen, wide, { x: 13, y: 5 }), 11);
  // A row of nothing has no character.
  const empty = await terminal('\r\nx');
  assert.equal(indexAt(empty.screen, readLines(empty.screen)[0] ?? assert.fail('no row'), { x: 0, y: 0 }), -1);
});

test('a find reads as far back as the desktop’s terminal keeps, and no further', () => {
  const total = MOST_ROWS + 30;
  const long: TerminalScreen = { cols: () => 20, position: () => ({ offset: 0, total, visible: 6 }), scrollBy: () => {}, read: () => '', mark: () => {}, unmark: () => {} };
  const lines = readLines(long);
  assert.deepEqual([lines[0]?.row, lines.at(-1)?.row, lines.length], [24, total - 1, MOST_ROWS + 6]);
});

test('blank rows are lines of their own, not a wrapped line', async () => {
  const { screen } = await terminal('abc');
  assert.deepEqual(
    readLines(screen).map((line) => line.text),
    ['abc', '', '', '', '', ''],
  );
});

test('characters of a line are marked where they are drawn, as far as they are in sight', async () => {
  const { screen } = await full();
  const lines = readLines(screen);
  const { spied, marked } = marking(screen);
  markSpan(spied, lineOf(lines, 'https'), { start: 0, end: 5 });
  markSpan(spied, lineOf(lines, 'bold'), { start: 10, end: 12 });
  markSpan(spied, lineOf(lines, 'line 1'), { start: 0, end: 2 });
  assert.deepEqual(marked, [
    [
      { x: 0, y: 2 },
      { x: 4, y: 2 },
    ],
    [
      { x: 10, y: 5 },
      { x: 12, y: 5 },
    ],
  ]);
});

test('a line partly out of sight is marked up to the edge, and one below is not', async () => {
  const { screen } = await terminal(`${LONG}\r\n${numbered(1, 4)}`);
  const above = marking(screen);
  markSpan(above.spied, lineOf(readLines(screen), 'https'), { start: 0, end: 45 });
  assert.deepEqual(above.marked, [
    [
      { x: 0, y: 0 },
      { x: 4, y: 1 },
    ],
  ]);
  const { screen: other } = await terminal(`${numbered(1, 8)}\r\n${LONG}`);
  const long = lineOf(readLines(other), 'https');
  scroll(other, 'line-up');
  scroll(other, 'line-up');
  const below = marking(other);
  markSpan(below.spied, long, { start: 0, end: 45 });
  assert.deepEqual(below.marked, [
    [
      { x: 0, y: 5 },
      { x: 19, y: 5 },
    ],
  ]);
  scroll(other, 'top');
  markSpan(below.spied, long, { start: 0, end: 45 });
  assert.equal(below.marked.length, 1);
});

test('a terminal with no such native functions has no history to offer', async () => {
  const { made } = await terminal('x');
  for (const name of ['lib', 'handle']) {
    const kept: unknown = Reflect.get(made, name);
    for (const value of [null, {}]) {
      Reflect.set(made, name, value);
      assert.equal(screenOf(made), null);
    }
    Reflect.set(made, name, kept);
  }
});
