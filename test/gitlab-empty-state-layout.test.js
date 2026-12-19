// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The empty states with a word button (ws-btn): the GitLab tab's Read again, and the Try again of Pull Requests, Issues, Actions and
// Git changes, which share `.git-empty-state`. The room above the button is for all of them on purpose (the Worktrees list had it already).
// This pins the rule's text only: the computed style is a matter for the app, run by hand.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the word button of an empty state has room above it, in every tab that uses the empty state', () => {
  assert.equal(rule('.git-empty-state .ws-btn')['margin-top'], '6px');
});
