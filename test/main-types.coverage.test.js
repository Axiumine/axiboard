// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// main-types.ts only describes the shapes main.ts hands to modules that stay
// CommonJS: it must stay a module with no runtime export, so that loading it
// (as the coverage run does) puts nothing in a bundle and changes nothing.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('main-types is loaded as a module with nothing to export', () => {
  const loaded = require(srcPaths.file('src/main/main-types.ts'));
  assert.deepEqual(Object.keys(loaded), []);
});
