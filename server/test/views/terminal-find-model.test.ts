// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a find in a terminal finds and says, by the rules of the desktop's find bar.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { countText, findIn, MOST_MATCHES, nearest, NOTHING, stepped } from '../../src/views/terminal/find-model';
import type { Line } from '../../src/views/terminal/scrollback';

const line = (row: number, text: string): Line => ({ row, parts: [text], text });
const LINES = [line(0, 'abc abc'), line(1, 'ABC')];
const starts = (options: Parameters<typeof findIn>[1]) => findIn(LINES, options).matches.map(({ row, start, end }) => [row, start, end]);

test('the options of the desktop: case, whole word and regular expression', () => {
  assert.deepEqual(starts({ query: 'abc' }), [
    [0, 0, 3],
    [0, 4, 7],
    [1, 0, 3],
  ]);
  assert.deepEqual(starts({ query: 'abc', matchCase: true }).length, 2);
  assert.deepEqual(starts({ query: 'ab', wholeWord: true }), []);
  assert.deepEqual(starts({ query: 'a.c', isRegex: true }).length, 3);
  assert.equal(findIn(LINES, { query: '' }), NOTHING);
  assert.match(findIn(LINES, { query: '(', isRegex: true }).error ?? '', /Invalid regular expression/);
});

test('a match on a wrapped line has the row it starts on', () => {
  const wrapped: Line = { row: 4, parts: ['aaaa', 'bbbb'], text: 'aaaabbbb' };
  assert.deepEqual(
    findIn([wrapped], { query: 'bb' }).matches.map((match) => match.row),
    [5, 5],
  );
});

test('the count stops where the desktop stops', () => {
  const found = findIn([line(0, 'a'.repeat(MOST_MATCHES + 5)), line(1, 'a')], { query: 'a' });
  assert.deepEqual([found.matches.length, found.more], [MOST_MATCHES, true]);
  assert.equal(countText('a', found, 0), '1 of 1000+');
});

test('the next and the previous go round, also from a match that is gone', () => {
  const { matches } = findIn(LINES, { query: 'abc' });
  assert.equal(nearest([], null), -1);
  assert.equal(nearest(matches, null), 0);
  assert.equal(nearest(matches, { row: 0, start: 2 }), 1);
  assert.equal(nearest(matches, { row: 9, start: 0 }), 0);
  assert.deepEqual([stepped(matches, null, 1), stepped([], { row: 0, start: 0 }, 1)], [0, -1]);
  assert.deepEqual([stepped(matches, { row: 0, start: 4 }, 1), stepped(matches, { row: 0, start: 0 }, -1)], [2, 2]);
  // Gone: the one after it is the next, the one before it the previous.
  assert.deepEqual([stepped(matches, { row: 0, start: 2 }, 1), stepped(matches, { row: 0, start: 2 }, -1)], [1, 0]);
});

test('the words of the count', () => {
  const found = findIn(LINES, { query: 'abc' });
  assert.deepEqual([countText('', found, 0), countText('abc', found, 1), countText('z', NOTHING, -1), countText('(', { ...NOTHING, error: 'x' }, -1)], ['', '2 of 3', 'No results', 'Invalid']);
});
