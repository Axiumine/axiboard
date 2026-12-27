// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// From a pixel of the image an agent looked at to the point of the screen it
// shows, and back (src/main/screen/coordinates.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { ShotMap, fitted } = require(srcPaths.file('src/main/screen/coordinates'));

/** How far two points are, on the side where they are further. */
const apart = (a, b) => Math.max(Math.abs(a.x - b.x), Math.abs(a.y - b.y));

test('an image is made as large as a model reads it without making it smaller', () => {
  // What the services do to these sizes: the image must already be so, or every point is off.
  assert.deepEqual(fitted({ width: 1920, height: 1080 }), { width: 1456, height: 819 });
  assert.deepEqual(fitted({ width: 1075, height: 1520 }), { width: 924, height: 1307 });
  assert.deepEqual(fitted({ width: 1456, height: 819 }), { width: 1456, height: 819 });
  assert.deepEqual(fitted({ width: 800, height: 600 }), { width: 800, height: 600 });
});

test('a long and narrow image stops at the longest side, and never at nothing', () => {
  assert.deepEqual(fitted({ width: 6000, height: 300 }), { width: 1568, height: 78 });
  assert.deepEqual(fitted({ width: 300, height: 6000 }), { width: 78, height: 1568 });
  assert.deepEqual(fitted({ width: 5000, height: 1 }), { width: 1568, height: 1 });
});

test('a half rounds to the even side, as the services round it', () => {
  // 1568 / 6272 of 2 is 0.5 and of 6 is 1.5: 0.5 goes to nothing, which is one, and 1.5 to two.
  assert.deepEqual(fitted({ width: 6272, height: 2 }), { width: 1568, height: 1 });
  assert.deepEqual(fitted({ width: 6272, height: 6 }), { width: 1568, height: 2 });
});

test('a pixel is the middle of what it shows', () => {
  const map = new ShotMap({ width: 100, height: 50 }, { x: 0, y: 0, width: 200, height: 100 });
  assert.deepEqual(map.toScreen({ x: 0, y: 0 }), { x: 1, y: 1 });
  assert.deepEqual(map.toScreen({ x: 99, y: 49 }), { x: 199, y: 99 });
});

test('a screen to the left of the main one, or above it, has points below zero', () => {
  const map = new ShotMap({ width: 1456, height: 819 }, { x: -1920, y: -300, width: 1920, height: 1080 });
  assert.ok(apart(map.toScreen({ x: 0, y: 0 }), { x: -1920, y: -300 }) <= 1);
  assert.ok(apart(map.toScreen({ x: 1455, y: 818 }), { x: 0, y: 780 }) <= 1);
  assert.ok(apart(map.toScreen({ x: 728, y: 409 }), { x: -960, y: 240 }) <= 1);
});

test('there and back is the same pixel, at every scale', () => {
  const areas = [
    { x: 0, y: 0, width: 2056, height: 1329 },
    { x: -2560, y: 40, width: 2560, height: 1440 },
    { x: 1512.5, y: -982, width: 1280, height: 800 },
    { x: 33, y: 44, width: 301, height: 207 },
  ];
  for (const area of areas) {
    for (const scale of [1, 1.25, 1.5, 2]) {
      const image = fitted({ width: Math.round(area.width * scale), height: Math.round(area.height * scale) });
      const map = new ShotMap(image, area);
      for (const point of [
        { x: 0, y: 0 },
        { x: 17, y: 3 },
        { x: image.width - 1, y: image.height - 1 },
      ]) {
        assert.deepEqual(map.toImage(map.toScreen(point)), point);
      }
    }
  }
});

test('a point of the screen the image does not show has no pixel', () => {
  const map = new ShotMap({ width: 100, height: 100 }, { x: 10, y: 10, width: 100, height: 100 });
  assert.deepEqual(map.toImage({ x: 10, y: 10 }), { x: 0, y: 0 });
  for (const point of [
    { x: 9.9, y: 50 },
    { x: 50, y: 9.9 },
    { x: 110, y: 50 },
    { x: 50, y: 110 },
  ])
    assert.equal(map.toImage(point), null);
});

test('a pixel is in the image, or is not', () => {
  const map = new ShotMap({ width: 100, height: 50 }, { x: 0, y: 0, width: 100, height: 50 });
  for (const point of [
    { x: 0, y: 0 },
    { x: 99, y: 49 },
  ])
    assert.equal(map.holds(point), true);
  for (const point of [
    { x: -1, y: 0 },
    { x: 0, y: -1 },
    { x: 100, y: 0 },
    { x: 0, y: 50 },
    { x: NaN, y: 0 },
  ])
    assert.equal(map.holds(point), false);
});

test('a size is as large on the screen as it looks in the image', () => {
  const map = new ShotMap({ width: 100, height: 50 }, { x: 500, y: 500, width: 200, height: 100 });
  assert.deepEqual(map.toScreenSize({ width: 10, height: 5 }), { width: 20, height: 10 });
});
