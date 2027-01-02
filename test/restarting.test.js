// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The mark of a session being restarted, which the renderer and the terminal read when a process ends.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const R = require(srcPaths.file('src/common/restarting.ts'));

test('a session is being restarted from its mark until the function returned is called', () => {
  assert.equal(R.isRestarting('one'), false);
  const release = R.markRestarting('one');
  assert.equal(R.isRestarting('one'), true);
  assert.equal(R.isRestarting('two'), false);
  release();
  assert.equal(R.isRestarting('one'), false);
});
