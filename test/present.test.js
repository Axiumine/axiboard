// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { present } = require(srcPaths.file('src/common/present'));

test('present gives back what is there, a falsy value too', () => {
  const row = { id: 'a' };
  assert.equal(present(row, 'row'), row);
  for (const value of ['', 0, false]) assert.equal(present(value, 'value'), value);
});

test('present names what is not there', () => {
  assert.throws(() => present(null, 'saved track'), { name: 'TypeError', message: 'No saved track' });
  assert.throws(() => present(undefined, 'saved track'), TypeError);
});
