// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/common/tag-end.ts: where a tag of HTML ends.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { tagEnd } = require(srcPaths.file('src/common/tag-end'));

test('a tag ends at the first ">" outside quotes', () => {
  assert.equal(tagEnd('<a>', 2, new Set()), 2);
  assert.equal(tagEnd('<a b=">" c=\'>\'>x>', 2, new Set()), 14);
});

test('a tag that never ends has no end, and no place of it is read twice', () => {
  const dead = new Set();
  assert.equal(tagEnd('<a b <c "> d', 2, dead), -1);
  assert.deepEqual([...dead], [2, 3, 4, 5, 6, 7, 8]);
  assert.equal(tagEnd('<a b <c "> d', 7, dead), -1);
  assert.equal(dead.size, 7);
  assert.equal(tagEnd('<a b', 2, new Set()), -1);
});

test('a tag that starts within the quotes of one that never ends is still read to its own end', () => {
  const text = '<a x="<b>';
  const dead = new Set();
  assert.equal(tagEnd(text, 2, dead), -1);
  assert.equal(tagEnd(text, 8, dead), 8);
});
