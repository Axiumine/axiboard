// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Axiboard Remote's Windows build (companion/desktop/scripts/sign-win.mjs): signed as Axiboard's is.
const { test } = require('node:test');
const assert = require('node:assert/strict');

test('Axiboard Remote signs as Axiboard does', async () => {
  const wrapper = await import('../companion/desktop/scripts/sign-win.mjs');
  const root = await import('../scripts/sign-win.mjs');
  assert.equal(wrapper.sign, root.sign);
  assert.equal(wrapper.beforePack, root.beforePack);
});
