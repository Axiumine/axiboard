// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// "Continue in…" (src/renderer/legacy/style.css): the window has a fixed width, so the instructions field is only
// made taller. With the browser's own `resize: both` it could be dragged out of the window.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const paths = require('../testing/paths');

test('the instructions field of the window can only be made taller', () => {
  const style = fs.readFileSync(paths.file('src/renderer/legacy/style.css'), 'utf8');
  assert.match(style, /^\.continue-dialog textarea \{ resize: vertical; \}$/m);
});
