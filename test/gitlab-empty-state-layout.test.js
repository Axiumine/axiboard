// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The empty states of the GitLab tab: the Read again button is a word button (ws-btn), and sits apart from the text above it.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the word button of an empty state has room above it', () => {
  assert.equal(rule('.git-empty-state .ws-btn')['margin-top'], '6px');
});
