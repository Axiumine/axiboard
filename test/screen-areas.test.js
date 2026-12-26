// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Areas of the screen (src/main/screen/areas.ts): what two share, and what is
// left of one without others, which is where a drawing may be seen.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { common, holds, isRoom, touches, without } = require(srcPaths.file('src/main/screen/areas'));

const area = (x, y, width, height) => ({ x, y, width, height });
const WHOLE = area(0, 0, 12, 10);

test('two areas share a part, or do not touch', () => {
  assert.deepEqual(common(area(0, 0, 10, 10), area(5, 6, 10, 10)), area(5, 6, 5, 4));
  assert.equal(common(area(0, 0, 10, 10), area(10, 0, 10, 10)), null);
  assert.deepEqual([holds(WHOLE, area(1, 1, 2, 2)), holds(WHOLE, area(11, 1, 2, 2)), holds(WHOLE, area(20, 1, 2, 2))], [true, false, false]);
  assert.deepEqual([touches(WHOLE, area(11, 9, 9, 9)), touches(WHOLE, area(12, 0, 9, 9))], [true, false]);
});

test('an area that is none touches everything', () => {
  for (const none of [area(0, 0, 0, 5), area(0, 0, 5, -1), area(Number.NaN, 0, 5, 5), area(0, Number.POSITIVE_INFINITY, 5, 5)]) {
    assert.equal(isRoom(none), false);
    assert.equal(touches(none, area(500, 500, 1, 1)), true);
  }
  assert.equal(isRoom(WHOLE), true);
});

test('what is left without some others is all the rest, once, and nothing of them', () => {
  const holds1 = (of, x, y) => x >= of.x && x < of.x + of.width && y >= of.y && y < of.y + of.height;
  for (const holes of [
    [], [area(3, 3, 4, 4)], [area(-5, -5, 8, 8)], [area(3, -1, 2, 20)], [area(2, 2, 5, 5), area(4, 4, 5, 5)], [area(2, 2, 5, 5), area(2, 2, 5, 5)],
    [area(0, 0, 6, 10), area(6, 0, 6, 10)], [WHOLE], [area(50, 50, 5, 5)],
  ]) {
    const left = without(WHOLE, holes);
    assert.ok(left.every(isRoom), 'no part of nothing: with none left, nothing is drawn');
    for (let x = -1; x < 14; x += 1) {
      for (let y = -1; y < 12; y += 1) {
        const wanted = holds1(WHOLE, x, y) && !holes.some(hole => holds1(hole, x, y)) ? 1 : 0;
        assert.equal(left.filter(part => holds1(part, x, y)).length, wanted, `${x},${y} of ${JSON.stringify(holes)}`);
      }
    }
  }
});
