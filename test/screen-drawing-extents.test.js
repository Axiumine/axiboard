// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of the screen a drawing covers (src/common/screen-drawing.ts): the
// page places its words by it, and nothing it covers may be Axiboard's.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { extentsOf, hasRoom, tagArea, tagOf, wordsArea } = require(srcPaths.file('src/common/screen-drawing'));

const ABOUT = { x: 100, y: 50, width: 800, height: 600 };
const at = { x: 300, y: 200 };
const holds = (outer, inner) => outer.x <= inner.x && outer.y <= inner.y && outer.x + outer.width >= inner.x + inner.width && outer.y + outer.height >= inner.y + inner.height;
const drawing = (marks) => ({ by: 'a session', keys: null, about: ABOUT, marks });

test('each shape is covered whole, with the edge around it', () => {
  for (const [mark, shape] of [
    [
      { kind: 'circle', at, radius: { width: 30, height: 20 } },
      { x: 270, y: 180, width: 60, height: 40 },
    ],
    [
      { kind: 'box', area: { ...at, width: 50, height: 40 } },
      { ...at, width: 50, height: 40 },
    ],
    [
      { kind: 'arrow', from: at, to: { x: 250, y: 400 } },
      { x: 250, y: 200, width: 50, height: 200 },
    ],
    [
      { kind: 'pointer', at },
      { x: 289, y: 189, width: 22, height: 22 },
    ],
    [
      { kind: 'step', at, number: 3 },
      { x: 286, y: 186, width: 28, height: 28 },
    ],
  ]) {
    const [covered, tag, ...others] = extentsOf(drawing([{ ...mark, text: null }]));
    assert.deepEqual(others, []);
    assert.ok(holds(covered, shape), mark.kind);
    assert.ok(covered.width > shape.width && covered.width <= shape.width + 40, mark.kind);
    assert.deepEqual(tag, tagArea(ABOUT, tagOf(drawing([]))));
  }
});

test('words are beside their mark, as wide as their letters may be, and in what the drawing is about', () => {
  const label = (place, text) => wordsArea({ kind: 'label', at: place, text }, ABOUT);
  const short = label(at, 'Here');
  assert.deepEqual({ x: short.x, y: short.y }, at);
  assert.ok(short.width < 100);
  assert.ok(label(at, 'x'.repeat(60)).width <= 472);
  for (const place of [
    { x: 890, y: 640 },
    { x: -50, y: -9 },
  ])
    assert.ok(holds(ABOUT, label(place, 'Far away')), JSON.stringify(place));
  // A mark with no words of its own keeps the room of its sides alone, in the same place.
  const none = wordsArea({ kind: 'pointer', at, text: null }, ABOUT);
  assert.deepEqual([none.x - at.x, none.y - at.y, none.width < short.width], [16, 8, true]);
  // Below the shape, not on it.
  assert.deepEqual(
    [
      { kind: 'circle', at, radius: { width: 30, height: 20 } },
      { kind: 'box', area: { ...at, width: 50, height: 40 } },
      { kind: 'arrow', from: at, to: { x: 250, y: 100 } },
      { kind: 'pointer', at },
      { kind: 'step', at, number: 3 },
    ].map((mark) => {
      const { x, y } = wordsArea({ ...mark, text: 'Here' }, ABOUT);
      return [x - at.x, y - at.y];
    }),
    [
      [0, 28],
      [0, 48],
      [0, 8],
      [16, 8],
      [20, -12],
    ],
  );
  assert.equal(extentsOf(drawing([{ kind: 'label', at, text: 'Here' }])).length, 2);
  assert.equal(extentsOf(drawing([{ kind: 'pointer', at, text: 'Here' }])).length, 3);
});

test('a strip of a window has no room for a drawing: its words and its name need some', () => {
  assert.deepEqual(
    [
      [160, 60],
      [800, 600],
      [159, 600],
      [800, 59],
      [10, 600],
    ].map(([width, height]) => hasRoom({ x: 0, y: 100, width, height })),
    [true, true, false, false, false],
  );
  const least = { x: 0, y: 100, width: 160, height: 60 };
  for (const covered of extentsOf({ ...drawing([{ kind: 'label', at: { x: 5, y: 110 }, text: 'x'.repeat(60) }]), about: least })) assert.ok(holds(least, covered), JSON.stringify(covered));
});

test('whose drawing it is stands at the foot of what it is about, never wider', () => {
  const tag = tagArea(ABOUT, 'Drawn by Axiboard for "Fix the parser"');
  assert.ok(holds(ABOUT, tag));
  assert.equal(tag.x + tag.width / 2, 500);
  const narrow = { x: 0, y: 0, width: 120, height: 90 };
  assert.ok(holds(narrow, tagArea(narrow, 'x'.repeat(300))));
});
