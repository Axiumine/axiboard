// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
'use strict';
// What is asked of the hands, in the units of an image, read into what they do, in points of the screen.
const test = require('node:test');
const assert = require('node:assert/strict');
const { file } = require('../testing/paths');
const { readAct, ACTS } = require(file('src/main/hands/acts'));
const { ShotMap } = require(file('src/main/screen/coordinates'));

// A window at 100,50 of 800 by 400, on a screen to the left of the main one; the image is half as large.
const MAP = new ShotMap({ width: 400, height: 200 }, { x: -900, y: 50, width: 800, height: 400 });
const read = (args) => readAct(args, MAP);

test('a click is at the middle of what the pixel shows', () => {
  assert.deepEqual(read({ act: 'click', x: 10, y: 20 }), { act: 'click', at: { x: -879, y: 91 }, button: 'left', times: 1 });
  assert.deepEqual(read({ act: 'double-click', x: 0, y: 0 }), { act: 'click', at: { x: -899, y: 51 }, button: 'left', times: 2 });
  assert.deepEqual(read({ act: 'right-click', x: 0, y: 0 }), { act: 'click', at: { x: -899, y: 51 }, button: 'right', times: 1 });
});

test('a drag has two ends, both in the image', () => {
  assert.deepEqual(read({ act: 'drag', x: 0, y: 0, toX: 399, toY: 199 }), { act: 'drag', from: { x: -899, y: 51 }, to: { x: -101, y: 449 } });
  assert.throws(() => read({ act: 'drag', x: 0, y: 0 }), /"toX" and "toY"/);
  assert.throws(() => read({ act: 'drag', x: 0, y: 0, toX: 400, toY: 0 }), /outside the image/);
});

test('scrolling goes down, or up below zero, a few notches at a time', () => {
  assert.deepEqual(read({ act: 'scroll', x: 0, y: 0, by: 3 }), { act: 'scroll', at: { x: -899, y: 51 }, by: 3 });
  assert.deepEqual(read({ act: 'scroll', x: 0, y: 0, by: -10 }).by, -10);
  for (const by of [undefined, 0, 11, -11, 1.5]) assert.throws(() => read({ act: 'scroll', x: 0, y: 0, by }), /"by"/, String(by));
});

test('text and keys go where the keyboard is, and need no place', () => {
  assert.deepEqual(read({ act: 'type', text: 'perché' }), { act: 'type', text: 'perché' });
  assert.deepEqual(read({ act: 'keys', keys: 'ctrl+a' }), { act: 'keys', keys: { with: ['main'], key: 'a' } });
  assert.throws(() => read({ act: 'type' }), /no text/);
  assert.throws(() => read({ act: 'keys' }), Error);
});

test('no place, or one outside the image, is never guessed', () => {
  for (const act of ['click', 'double-click', 'right-click', 'scroll', 'drag']) assert.throws(() => read({ act, by: 1, toX: 1, toY: 1 }), /"x" and "y"/, act);
  for (const [x, y] of [
    [-1, 0],
    [400, 0],
    [0, 200],
    [NaN, 0],
  ])
    assert.throws(() => read({ act: 'click', x, y }), /outside the image/, [x, y].join(', '));
});

test('there is nothing else to ask for', () => {
  assert.deepEqual([...ACTS], ['click', 'double-click', 'right-click', 'drag', 'scroll', 'type', 'keys']);
  assert.throws(() => read({ act: 'open' }), /No such act/);
});
