// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The folder card of the Node Knowledge overview: its Refresh used to be clipped at the card's edge when the name and its tags
// left no room. The header wraps, and the button keeps its size and goes to the right, on a line of its own when it must.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the header of a folder card wraps, and its button keeps its size at the right', () => {
  assert.equal(rule('.kn-folder-card .ws-card-h')['flex-wrap'], 'wrap');
  assert.equal(rule('.kn-folder-card .ws-ghost')['margin-left'], 'auto');
  assert.equal(rule('.kn-folder-card .ws-ghost').flex, '0 0 auto');
});
