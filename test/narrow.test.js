// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// src/common/narrow.ts: a value checked against a type guard where the code would otherwise assert its type.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { narrowed } = require(srcPaths.file('src/common/narrow'));

const isText = (value) => typeof value === 'string';

test('a value the guard accepts is given back', () => {
  assert.equal(narrowed('words', isText, 'a text'), 'words');
});

test('a value the guard refuses is a TypeError that names what was wanted', () => {
  assert.throws(() => narrowed(3, isText, 'a text'), { name: 'TypeError', message: 'Not a text' });
});
