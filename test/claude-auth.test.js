// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// claude-auth.ts: how what Claude Code says of its plan is shown in the status bar and in Stats.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');

const { transformUsageResponse } = require(srcPaths.file('claude-auth'));

test('the flat buckets and the limits rows are mapped, percentages floored', () => {
  const answer = {
    five_hour: { utilization: 12.9 },
    seven_day: { utilization: 40.2 },
    seven_day_sonnet: null,
    seven_day_opus: { utilization: null },
    limits: [{ kind: 'session', percent: 12.9 }, { kind: 'weekly_all', percent: 40.2, severity: 'warning' }, { kind: 'weekly_model', percent: 3.7, scope: { model: { display_name: 'Opus' } } }, { kind: 'weekly_other', percent: 1 }, { kind: 'skipped', percent: null }, null],
  };
  assert.deepEqual(transformUsageResponse(answer), {
    session: 12,
    weekAll: 40,
    limits: [
      { kind: 'session', label: 'Current session', model: null, percent: 12, reset: null, severity: 'normal' },
      { kind: 'weekly_all', label: 'Week (all models)', model: null, percent: 40, reset: null, severity: 'warning' },
      { kind: 'weekly_model', label: 'Week (Opus)', model: 'Opus', percent: 3, reset: null, severity: 'normal' },
      { kind: 'weekly_other', label: 'Week', model: null, percent: 1, reset: null, severity: 'normal' },
    ],
  });
});

test('the legacy keys are backfilled from limits, resets included', () => {
  const at = new Date(Date.now() + 2 * 3600 * 1000);
  at.setMinutes(0, 0, 0);
  const answer = {
    limits: [
      { kind: 'session', percent: 5, resets_at: at.toISOString() },
      { kind: 'weekly_all', percent: 9 },
    ],
  };
  const usage = transformUsageResponse(answer);
  assert.equal(usage.session, 5);
  assert.equal(usage.weekAll, 9);
  assert.equal(usage.weekAllReset, undefined);
  assert.equal(typeof usage.sessionReset, 'string');
  assert.equal(usage.sessionReset, usage.limits[0].reset);
  assert.match(usage.sessionReset, /^(tomorrow at )?\d{1,2}(am|pm) \(.*\)$/);
});

test('flat bucket resets are formatted, from seconds, milliseconds or ISO strings', () => {
  const far = new Date(2031, 0, 15, 14, 30, 0);
  const answer = {
    five_hour: { utilization: 1, resets_at: Math.floor(far.getTime() / 1000) },
    seven_day: { utilization: 2, resets_at: far.getTime() },
    seven_day_sonnet: { utilization: 3, resets_at: far.toISOString() },
    seven_day_opus: { utilization: 4, resets_at: 'not a date' },
  };
  const usage = transformUsageResponse(answer);
  assert.match(usage.sessionReset, /^Jan 15 at 2:30pm \(.*\)$/);
  assert.equal(usage.weekAllReset, usage.sessionReset);
  assert.equal(usage.weekSonnetReset, usage.sessionReset);
  assert.equal(usage.weekOpusReset, null);
  assert.deepEqual([usage.session, usage.weekAll, usage.weekSonnet, usage.weekOpus], [1, 2, 3, 4]);
});

test('an empty answer maps to an empty object', () => {
  for (const answer of [{}, null, undefined, false]) assert.deepEqual(transformUsageResponse(answer), {});
});

test('a row of limits with no kind keeps a null kind, and a weekly_all row with a reset backfills the reset too', () => {
  const at = new Date(Date.now() + 2 * 3600 * 1000);
  at.setMinutes(0, 0, 0);
  const answer = {
    limits: [{ percent: 3.7 }, { kind: 'weekly_all', percent: 9, resets_at: at.toISOString() }],
  };
  const usage = transformUsageResponse(answer);
  assert.equal(usage.limits[0].kind, null);
  assert.equal(usage.limits[0].label, 'Week');
  assert.equal(usage.limits[0].percent, 3);
  assert.equal(usage.weekAll, 9);
  assert.equal(typeof usage.weekAllReset, 'string');
  assert.equal(usage.weekAllReset, usage.limits[1].reset);
});

test('a bucket that cannot be read is logged and left out, and the others are mapped', (t) => {
  const logged = t.mock.method(console, 'error', () => {});
  const answer = { five_hour: { utilization: 12.9 } };
  Object.defineProperty(answer, 'seven_day', {
    get() {
      throw new Error('unreadable bucket');
    },
    enumerable: true,
  });
  const usage = transformUsageResponse(answer);
  assert.equal(usage.session, 12);
  assert.equal(usage.weekAll, undefined);
  assert.deepEqual(
    logged.mock.calls.map((call) => call.arguments),
    [['[claude-auth] Error mapping bucket', 'seven_day', 'unreadable bucket']],
  );
});
