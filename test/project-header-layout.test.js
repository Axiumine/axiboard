// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The project header at a narrow width (src/renderer/legacy/style.css): its name used to shrink to one letter beside the
// buttons. The line wraps before the title gives way, so the buttons take a line of their own, and the name is cut short with an
// ellipsis (the whole name is its title) only when it alone is wider than the line. The window's header does the same with its tabs.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the project header wraps before the name gives way, and the buttons move to a line of their own', () => {
  assert.equal(rule('.ws-title-line')['flex-wrap'], 'wrap', 'the title line wraps');
  assert.equal(rule('.ws-title-line .ws-title')['max-width'], '100%', 'never wider than the line');
  assert.equal(rule('.ws-actions')['margin-left'], 'auto', 'the buttons stay at the right when they have a line of their own');
  assert.equal(rule('.ws-actions')['flex-wrap'], 'wrap');
});

test('the header of a project window wraps before the name gives way, so the tabs move below it', () => {
  assert.equal(rule('.ws-header--window .ws-title-row')['flex-wrap'], 'wrap');
  assert.equal(rule('.ws-header--window .ws-title-line')['max-width'], '100%');
});
