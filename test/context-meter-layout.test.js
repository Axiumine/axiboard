// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session's context meter in a narrow row (src/renderer/legacy/style.css): it was the one part of the line that could
// shrink, so «207k» read «2», and its bar had no width of its own, so it did not show. A number cut short is a wrong number.
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { rule } = require('../testing/css-rules');

test('the meter is never cut: its neighbours in a session row end in an ellipsis instead', () => {
  const meter = rule('.context-meter');
  assert.equal(meter['flex-shrink'], '0');
  assert.equal(meter.overflow, undefined);
  const others = rule('.pane-meta:has(> :is(.context-meter, .quiet-mark, .pr-mark, .later-mark)) > span:not(.pane-dot):not(.pane-sep):not(.pane-cli-icon):not(.context-meter):not(.quiet-mark)');
  assert.deepEqual([others['min-width'], others.overflow, others['text-overflow']], ['0', 'hidden', 'ellipsis']);
});

test('the bar has a width of its own, a longer one above the chat', () => {
  assert.deepEqual([rule('.context-meter-track').flex, rule('.context-meter-track').width], ['none', '24px']);
  assert.equal(rule('.context-meter.chat-context .context-meter-track').width, '80px');
});

test('a project\'s session row, the narrowest, has no bar: it would leave no room for the date and the messages', () => {
  assert.equal(rule('.pane-meta > .context-meter > .context-meter-track').display, 'none');
});
