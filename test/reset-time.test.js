// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { formatResetTime } = require(srcPaths.file('codex-auth'));

// 10 March 2026, 10:00 local time.
const NOW = new Date(2026, 2, 10, 10, 0, 0);
const at = (day, hours, minutes = 0) => new Date(2026, 2, day, hours, minutes, 0);

test('a reset that cannot be read has no text', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  for (const value of [null, undefined, 0, '', 'nope']) assert.equal(formatResetTime(value), null, String(value));
});

test('seconds, milliseconds and an ISO date land on the same time', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  const reset = at(10, 15, 5);
  const text = formatResetTime(Math.floor(reset.getTime() / 1000));
  assert.match(text, /^3:05pm \(.+\)$/);
  assert.equal(formatResetTime(reset.getTime()), text);
  assert.equal(formatResetTime(reset.toISOString()), text);
});

test('the clock reads 12 at noon and at midnight, and drops the minutes on the hour', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  assert.match(formatResetTime(at(10, 12).getTime()), /^12pm \(/);
  assert.match(formatResetTime(at(11, 0).getTime()), /^tomorrow at 12am \(/);
  assert.match(formatResetTime(at(10, 11, 30).getTime()), /^11:30am \(/);
});

test('a reset today has the time, tomorrow says so, a later day has its date', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  assert.match(formatResetTime(at(10, 23).getTime()), /^11pm \(.+\)$/);
  assert.match(formatResetTime(at(11, 7).getTime()), /^tomorrow at 7am \(.+\)$/);
  assert.match(formatResetTime(at(20, 7).getTime()), /^Mar 20 at 7am \(.+\)$/);
});

test('a time zone the runtime does not name leaves the brackets empty', (t) => {
  t.mock.timers.enable({ apis: ['Date'], now: NOW.getTime() });
  t.mock.method(Intl, 'DateTimeFormat', () => ({ formatToParts: () => [] }));
  assert.equal(formatResetTime(at(10, 15).getTime()), '3pm ()');
});
