// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The words for a session at work that has gone quiet (shared/src/session-quiet-text.ts).
const { test } = require('node:test');
const assert = require('node:assert/strict');
const srcPaths = require('../testing/paths');

const { spanShort, quietShort, quietText, quietAlert } = require(srcPaths.file('shared/src/session-quiet-text'));

const MINUTE = 60_000;
const silent = { workingSince: 0, since: 30 * MINUTE };
const running = { ...silent, command: 'npm test' };

test('a span is in minutes, then in hours', () => {
  assert.deepEqual([-1, 59_999, 12 * MINUTE, 60 * MINUTE, 65 * MINUTE, 180 * MINUTE].map(spanShort), ['0m', '0m', '12m', '1h', '1h 5m', '3h']);
});

test('the mark, the sentence and the alert say for how long, and the command when there is one', () => {
  const now = 42 * MINUTE;
  assert.deepEqual([quietShort(silent, now), quietShort(running, now)], ['quiet 12m', 'command 12m']);
  assert.equal(quietText(silent, now), 'Working for 42m · quiet for 12m');
  assert.equal(quietText(running, now), 'Working for 42m · npm test running for 12m');
  assert.deepEqual(quietAlert(silent, now), { body: 'Working, but quiet for 12m', plain: 'Working, but quiet for 12m' });
  assert.deepEqual(quietAlert(running, now), { body: 'Still running after 12m: npm test', plain: 'A command is still running after 12m' });
});
