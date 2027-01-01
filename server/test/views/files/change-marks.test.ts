// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What a text differs in from its base: the marks of each line, going from change to change, and taking one back.
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { changeAt, changesBetween, marksOf, oldLines, reverted, stepChange } from '../../../src/views/files/change-marks';

const BASE = 'one\ntwo\nthree\nfour\nfive\n';
const TEXT = 'zero\none\nTWO\nthree\nfive\n';

const changesOf = (base: string, text: string) => {
  const changes = changesBetween(base, text);
  assert.ok(changes);
  return changes;
};

test('each change names the lines of both sides, and each line of the text its mark', () => {
  const changes = changesOf(BASE, TEXT);
  assert.deepEqual(changes, [
    { from: 0, count: 1, baseFrom: 0, baseCount: 0 },
    { from: 2, count: 1, baseFrom: 1, baseCount: 1 },
    { from: 4, count: 0, baseFrom: 3, baseCount: 1 },
  ]);
  assert.deepEqual(
    [...marksOf(BASE, TEXT, changes)],
    [
      [0, 'added'],
      [2, 'changed'],
      [4, 'removed'],
    ],
  );
  assert.deepEqual(
    changes.map((change) => oldLines(BASE, change)),
    [[], ['two'], ['four']],
  );
  assert.deepEqual(changesOf(BASE, BASE), []);
});

test('lines gone between kept ones and after the last are marked on the line beside them', () => {
  const changes = changesOf('a\nb\nc\n', 'x\nc');
  assert.deepEqual([...marksOf('a\nb\nc\n', 'x\nc', changes)].length, 2);
  const end = changesOf('a\nb\n', 'a');
  assert.deepEqual([...marksOf('a\nb\n', 'a', end)], [[0, 'removed']]);
  // A line both edited and with others gone before it keeps the mark of the edit.
  const both = changesOf('gone\nkeep me\n', 'keep m\n');
  assert.deepEqual([...marksOf('gone\nkeep me\n', 'keep m\n', both)], [[0, 'changed']]);
});

test('too many changes are not told', () => {
  const lines = (letter: string): string => Array.from({ length: 2000 }, (_, at) => `${letter}${at}`).join('\n');
  assert.equal(changesBetween(lines('a'), lines('b')), null);
});

test('the change under a line, and the next and previous one, around the end', () => {
  const changes = changesOf(BASE, TEXT);
  assert.equal(changeAt(changes, 0, 6)?.from, 0);
  assert.equal(changeAt(changes, 1, 6), undefined);
  assert.equal(changeAt(changes, 4, 6)?.baseCount, 1);
  assert.equal(changeAt(changesOf('a\nb\n', 'a'), 0, 1)?.baseCount, 1);
  assert.equal(stepChange(changes, 0, 1, 6)?.from, 2);
  assert.equal(stepChange(changes, 4, 1, 6)?.from, 0);
  assert.equal(stepChange(changes, 2, -1, 6)?.from, 0);
  assert.equal(stepChange(changes, 0, -1, 6)?.from, 4);
  assert.equal(stepChange([], 0, 1, 1), undefined);
});

test('taking a change back puts the lines of the base in its place, and only there', () => {
  const [added, edited, removed] = changesOf(BASE, TEXT);
  assert.ok(added && edited && removed);
  assert.equal(reverted(BASE, TEXT, added), 'one\nTWO\nthree\nfive\n');
  assert.equal(reverted(BASE, TEXT, edited), 'zero\none\ntwo\nthree\nfive\n');
  assert.equal(reverted(BASE, TEXT, removed), 'zero\none\nTWO\nthree\nfour\nfive\n');
});
