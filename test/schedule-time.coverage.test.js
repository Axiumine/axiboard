// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs src/common/schedule-time.ts through every branch of its timing, cron and wording.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const S = require(srcPaths.file('src/common/schedule-time.ts'));

const at = (h, m, day = 9) => new Date(2026, 8, day, h, m, 0, 0); // 9 Sep 2026 is a Wednesday
const clock = (h, m) => new Date(2000, 0, 1, h, m).toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

test('cronMatches reads *, steps, lists, ranges and numbers, five fields only', () => {
  const date = at(9, 30);
  assert.equal(S.cronMatches('* * * * *', date), true);
  assert.equal(S.cronMatches('*/10 * * * *', date), true);
  assert.equal(S.cronMatches('*/7 * * * *', date), false);
  assert.equal(S.cronMatches('*/0 * * * *', date), false, 'a step of 0 never matches');
  assert.equal(S.cronMatches('15,30 9 * * *', date), true);
  assert.equal(S.cronMatches('15,45 * * * *', date), false);
  assert.equal(S.cronMatches('30 8-10 * * *', date), true);
  assert.equal(S.cronMatches('30 10-12 * * *', date), false);
  assert.equal(S.cronMatches('30 9 9 9 3', date), true, 'a plain number each');
  assert.equal(S.cronMatches('30 9 9 9 4', date), false);
  assert.equal(S.cronMatches('30 9 *', date), false);
  assert.equal(S.cronMatches(null, date), false);
  assert.equal(S.cronMatches('1-5,*/10 * * * *', date), true, 'a list of a range and a step');
});

test('dueThisMinute follows each kind of schedule, with defaults for missing times', () => {
  assert.equal(S.dueThisMinute(null, at(9, 0)), false);
  assert.equal(S.dueThisMinute({ every: '15m' }, at(9, 45)), true);
  assert.equal(S.dueThisMinute({ every: '15m' }, at(9, 46)), false);
  assert.equal(S.dueThisMinute({ every: '30m' }, at(9, 30)), true);
  assert.equal(S.dueThisMinute({ every: '30m' }, at(9, 15)), false);
  assert.equal(S.dueThisMinute({ every: 'hour', atMinute: 20 }, at(14, 20)), true);
  assert.equal(S.dueThisMinute({ every: 'hour', atMinute: 'x' }, at(14, 0)), true, 'a bad minute is 0');
  assert.equal(S.dueThisMinute({ every: 'day' }, at(9, 0)), true, 'the hour defaults to 9');
  assert.equal(S.dueThisMinute({ every: 'day', atHour: 7, atMinute: 5 }, at(7, 5)), true);
  assert.equal(S.dueThisMinute({ every: 'day', atHour: 7, atMinute: 5 }, at(7, 6)), false);
  assert.equal(S.dueThisMinute({ every: 'weekdays' }, at(9, 0)), true);
  assert.equal(S.dueThisMinute({ every: 'weekdays' }, at(9, 0, 13)), false, 'a Sunday');
  assert.equal(S.dueThisMinute({ every: 'weekdays' }, at(9, 0, 12)), false, 'a Saturday');
  assert.equal(S.dueThisMinute({ every: 'week' }, at(9, 0, 7)), true, 'the weekday defaults to Monday');
  assert.equal(S.dueThisMinute({ every: 'week', weekday: 3 }, at(9, 0)), true);
  assert.equal(S.dueThisMinute({ every: 'week', weekday: 3 }, at(9, 0, 7)), false);
  assert.equal(S.dueThisMinute({ every: 'cron', cron: '0 9 * * 3' }, at(9, 0)), true);
  assert.equal(S.dueThisMinute({ every: 'nope' }, at(9, 0)), false);
});

test('nextDueAt walks the minutes after a time, and gives up past the lookahead', () => {
  assert.equal(S.nextDueAt(null, 0), null);
  assert.equal(S.nextDueAt({ every: 'nope' }, 0), null);
  const from = at(9, 0).getTime();
  assert.equal(S.nextDueAt({ every: '15m' }, from), at(9, 15).getTime(), 'strictly after');
  assert.equal(S.nextDueAt({ every: 'cron', cron: '0 0 31 2 *' }, from), null, 'a date that never comes');
});

test('missedRun looks for a due minute between the last run and now', () => {
  const now = at(12, 0).getTime();
  const base = { every: 'hour', atMinute: 30, catchUp: true };
  assert.equal(S.missedRun(null, now), false);
  assert.equal(S.missedRun({ ...base, catchUp: false, lastRunAt: at(9, 0).toISOString() }, now), false);
  assert.equal(S.missedRun({ ...base, lastRunAt: at(9, 0).toISOString() }, now), true);
  assert.equal(S.missedRun({ ...base, lastRunAt: at(11, 45).toISOString() }, now), false, 'the next one is after now');
  assert.equal(S.missedRun({ ...base, lastRunAt: null, created: at(9, 0).toISOString() }, now), true, 'created stands in for the last run');
  assert.equal(S.missedRun(base, now), false, 'no date at all');
  assert.equal(S.missedRun({ ...base, lastRunAt: 'nope' }, now), false);
  assert.equal(S.missedRun({ every: 'nope', catchUp: true, lastRunAt: at(9, 0).toISOString() }, now), false, 'no due minute');
});

test('describeTiming says each schedule in words', () => {
  assert.equal(S.describeTiming(null), '');
  assert.equal(S.describeTiming({ every: '15m' }), 'every 15 minutes');
  assert.equal(S.describeTiming({ every: '30m' }), 'every 30 minutes');
  assert.equal(S.describeTiming({ every: 'hour' }), 'every hour');
  assert.equal(S.describeTiming({ every: 'hour', atMinute: 5 }), 'every hour at :05');
  assert.equal(S.describeTiming({ every: 'day', atHour: 7, atMinute: 30 }), `every day at ${clock(7, 30)}`);
  assert.equal(S.describeTiming({ every: 'weekdays' }), `weekdays at ${clock(9, 0)}`);
  assert.equal(S.describeTiming({ every: 'week', weekday: 2 }), `Tuesdays at ${clock(9, 0)}`);
  assert.equal(S.describeTiming({ every: 'week' }), `Mondays at ${clock(9, 0)}`);
  assert.equal(S.describeTiming({ every: 'week', weekday: 9 }), `Mondays at ${clock(9, 0)}`, 'a weekday that does not exist');
  assert.equal(S.describeTiming({ every: 'nope' }), '');
  assert.equal(S.timeOfDay(13, 5), clock(13, 5));
});

test('describeTiming of an imported cron says the preset it equals, a step, or the raw text', () => {
  assert.equal(S.describeTiming({ every: 'cron', cron: '*/15 * * * *' }), 'every 15 minutes (from file)');
  assert.equal(S.describeTiming({ every: 'cron', cron: '0 7 * * 1-5' }), `weekdays at ${clock(7, 0)} (from file)`);
  assert.equal(S.describeTiming({ every: 'cron', cron: '*/20 * * * *' }), 'every 20 minutes (from file)');
  assert.equal(S.describeTiming({ every: 'cron', cron: '*/20 * * * 1' }), 'cron */20 * * * 1 (from file)', 'a step with another field');
  assert.equal(S.describeTiming({ every: 'cron', cron: ' 1,2 * * * * ' }), 'cron 1,2 * * * * (from file)');
  assert.equal(S.describeTiming({ every: 'cron', cron: 'a b' }), 'cron a b (from file)');
  assert.equal(S.describeTiming({ every: 'cron', cron: null }), 'cron  (from file)');
});

test('presetFromCron finds the preset a cron is exactly equal to', () => {
  assert.deepEqual(S.presetFromCron('*/15 * * * *'), { every: '15m' });
  assert.deepEqual(S.presetFromCron('*/30 * * * *'), { every: '30m' });
  assert.deepEqual(S.presetFromCron('5 * * * *'), { every: 'hour', atMinute: 5 });
  assert.deepEqual(S.presetFromCron('*/7 * * * *'), null, 'a step no preset has');
  assert.deepEqual(S.presetFromCron('30 8 * * *'), { every: 'day', atHour: 8, atMinute: 30 });
  assert.deepEqual(S.presetFromCron('30 8 * * 1-5'), { every: 'weekdays', atHour: 8, atMinute: 30 });
  assert.deepEqual(S.presetFromCron('30 8 * * 6'), { every: 'week', atHour: 8, atMinute: 30, weekday: 6 });
  assert.equal(S.presetFromCron('30 8 * * 7'), null);
  assert.equal(S.presetFromCron('30 8 * * 1,3'), null);
  assert.equal(S.presetFromCron('1 2 3'), null, 'not five fields');
  assert.equal(S.presetFromCron(null), null);
  assert.equal(S.presetFromCron('0 0 1 * *'), null, 'a day of the month');
  assert.equal(S.presetFromCron('0 0 * 1 *'), null, 'a month');
  assert.equal(S.presetFromCron('60 8 * * *'), null, 'a minute out of range');
  assert.equal(S.presetFromCron('30 24 * * *'), null, 'an hour out of range');
  assert.equal(S.presetFromCron('*/5 8 * * *'), null, 'a step of minutes at an hour');
  assert.equal(S.presetFromCron('30 */2 * * *'), null, 'a step of hours');
  assert.equal(S.presetFromCron('* * * * 1'), null, 'every minute of a weekday');
});

test('describeNextRun says how far off a run is', () => {
  const now = at(10, 0).getTime();
  assert.equal(S.describeNextRun(Number.NaN, now), '');
  assert.equal(S.describeNextRun(now + 60 * 1000, now), 'in a minute');
  assert.equal(S.describeNextRun(now + 12 * 60 * 1000, now), 'in 12 min');
  assert.equal(S.describeNextRun(at(15, 0).getTime(), now), `today ${clock(15, 0)}`);
  assert.equal(S.describeNextRun(at(8, 0, 10).getTime(), now), `tomorrow ${clock(8, 0)}`);
  const friday = at(8, 0, 11);
  assert.equal(S.describeNextRun(friday.getTime(), now), `${friday.toLocaleDateString(undefined, { weekday: 'short' })} ${clock(8, 0)}`);
  const later = at(8, 0, 25);
  assert.equal(S.describeNextRun(later.getTime(), now), `${later.toLocaleDateString(undefined, { month: 'short', day: 'numeric' })}, ${clock(8, 0)}`);
});

test('the tables the dialog offers', () => {
  assert.deepEqual(
    S.PRESETS.map((p) => p.every),
    ['15m', '30m', 'hour', 'day', 'weekdays', 'week'],
  );
  assert.equal(S.EVERY_VALUES.has('cron'), true);
  assert.equal(S.WEEKDAYS.length, 7);
});
