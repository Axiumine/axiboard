// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timing of a scheduled task with the one-shot: what it adds to schedule-time.ts, and that the rest is schedule-time's own.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const T = require(srcPaths.file('src/common/schedule-timing.ts'));
const S = require(srcPaths.file('src/common/schedule-time.ts'));

// Local-time dates, because a schedule's "9:00" is the user's 9:00.
const at = (...[y, mo, d, h, mi, s = 0]) => new Date(y, mo - 1, d, h, mi, s, 0);
const once = (when, extra = {}) => ({ every: 'once', runAt: when.toISOString(), ...extra });
const RUN = at(2026, 12, 24, 9, 30);

test('the presets are the repeating ones and then Once, and the values include once and cron', () => {
  assert.deepEqual(T.PRESETS, [...S.PRESETS, { every: 'once', label: 'Once' }]);
  assert.deepEqual([...T.EVERY_VALUES].sort(), [...S.EVERY_VALUES, 'once'].sort());
  assert.equal(T.EVERY_VALUES.has('cron'), true);
});

test('a one-shot is due in the minute of its runAt, in any second of it, and in no other', () => {
  const task = once(RUN);
  assert.equal(T.dueThisMinute(task, at(2026, 12, 24, 9, 30)), true);
  assert.equal(T.dueThisMinute(task, at(2026, 12, 24, 9, 30, 59)), true);
  assert.equal(T.dueThisMinute(task, at(2026, 12, 24, 9, 29, 59)), false);
  assert.equal(T.dueThisMinute(task, at(2026, 12, 24, 9, 31)), false);
  assert.equal(T.dueThisMinute(task, at(2027, 12, 24, 9, 30)), false, 'not on the same time of another year');
  assert.equal(T.dueThisMinute({ every: 'once' }, at(2026, 12, 24, 9, 30)), false, 'no date, never');
  assert.equal(T.dueThisMinute({ every: 'once', runAt: 'tomorrow' }, at(2026, 12, 24, 9, 30)), false, 'not a date, never');
});

test('a one-shot that has run is not due again, and a run by hand before its time does not use it up', () => {
  assert.equal(T.dueThisMinute(once(RUN, { lastRunAt: RUN.toISOString() }), RUN), false);
  assert.equal(T.dueThisMinute(once(RUN, { lastRunAt: at(2026, 12, 24, 9, 30, 20).toISOString() }), RUN), false, 'the tick was a few seconds into the minute');
  assert.equal(T.dueThisMinute(once(RUN, { lastRunAt: at(2026, 12, 20, 8, 0).toISOString() }), RUN), true, 'run by hand days before');
  assert.equal(T.dueThisMinute(once(RUN, { lastRunAt: 'bad' }), RUN), true, 'a last run that is not a date counts for nothing');
  const moved = once(at(2026, 12, 25, 10, 0), { lastRunAt: RUN.toISOString() });
  assert.equal(T.dueThisMinute(moved, at(2026, 12, 25, 10, 0)), true, 'moved to a later time, it is armed again');
});

test('nextDueAt of a one-shot is its minute while that is still to come, else null', () => {
  const task = once(at(2026, 12, 24, 9, 30, 45));
  assert.equal(T.nextDueAt(task, at(2026, 12, 20, 12, 0).getTime()), RUN.getTime(), 'the start of its minute');
  assert.equal(T.nextDueAt(task, at(2026, 12, 24, 9, 29, 59).getTime()), RUN.getTime());
  assert.equal(T.nextDueAt(task, RUN.getTime()), null, 'strictly after: its own minute has been');
  assert.equal(T.nextDueAt(task, at(2026, 12, 25, 0, 0).getTime()), null, 'gone by');
  assert.equal(T.nextDueAt(once(RUN, { lastRunAt: at(2026, 12, 24, 9, 30, 5).toISOString() }), at(2026, 12, 20, 0, 0).getTime()), null, 'already run');
  assert.equal(T.nextDueAt({ every: 'once' }, 0), null);
});

test('missedRun: only a one-shot that asked to catch up, was not run, and is past', () => {
  const created = at(2026, 12, 20, 8, 0).toISOString();
  const now = at(2026, 12, 25, 0, 0).getTime();
  assert.equal(T.missedRun(once(RUN, { catchUp: 1, created }), now), true);
  assert.equal(T.missedRun(once(RUN, { catchUp: true, created }), now), true);
  assert.equal(T.missedRun(once(RUN, { catchUp: true, created }), at(2026, 12, 24, 9, 0).getTime()), false, 'not yet');
  assert.equal(T.missedRun(once(RUN, { catchUp: 0, created }), now), false, 'did not ask');
  assert.equal(T.missedRun(once(RUN, { catchUp: true, created, lastRunAt: RUN.toISOString() }), now), false, 'ran');
  assert.equal(T.missedRun(once(RUN, { catchUp: true }), now), false, 'no date to count from');
});

test('describeTiming of a one-shot has its date and time, and "once" without a date', () => {
  const day = RUN.toLocaleDateString(undefined, { year: 'numeric', month: 'short', day: 'numeric' });
  const time = RUN.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });
  assert.equal(T.describeTiming(once(RUN)), `once on ${day} at ${time}`);
  assert.equal(T.describeTiming({ every: 'once' }), 'once');
});

test('every other timing is answered by schedule-time', () => {
  const daily = { every: 'day', atHour: 9, atMinute: 0, catchUp: true, created: at(2026, 12, 1, 0, 0).toISOString() };
  const wed = at(2026, 9, 9, 9, 0);
  assert.equal(T.dueThisMinute(daily, wed), S.dueThisMinute(daily, wed));
  assert.equal(T.dueThisMinute(null, wed), false);
  assert.equal(T.nextDueAt(daily, wed.getTime()), S.nextDueAt(daily, wed.getTime()));
  assert.equal(T.nextDueAt(null, wed.getTime()), null);
  assert.equal(T.missedRun(daily, at(2026, 12, 25, 0, 0).getTime()), S.missedRun(daily, at(2026, 12, 25, 0, 0).getTime()));
  assert.equal(T.describeTiming(daily), S.describeTiming(daily));
  assert.equal(T.describeTiming(null), '');
});

test('onceStatus: planned until its minute, done when it ran, missed when the minute went by', () => {
  const now = at(2026, 12, 24, 9, 0).getTime();
  assert.equal(T.onceStatus(once(RUN), now), 'planned');
  assert.equal(T.onceStatus(once(RUN), RUN.getTime()), 'missed', 'its own minute has begun and no run is recorded');
  assert.equal(T.onceStatus(once(RUN), at(2026, 12, 25, 0, 0).getTime()), 'missed');
  assert.equal(T.onceStatus(once(RUN, { lastRunAt: at(2026, 12, 24, 9, 30, 4).toISOString() }), at(2026, 12, 25, 0, 0).getTime()), 'done');
  assert.equal(T.onceStatus(once(RUN, { lastRunAt: at(2026, 12, 20, 8, 0).toISOString() }), now), 'planned', 'a run by hand before its time');
  assert.equal(T.onceStatus({ every: 'once' }, now), 'missed', 'no date');
});

test('a schedule-time namespace without a default export is read as the API itself', () => {
  const timeFile = require.resolve(srcPaths.file('src/common/schedule-time.ts'));
  const timingFile = require.resolve(srcPaths.file('src/common/schedule-timing.ts'));
  const saved = { time: require.cache[timeFile], timing: require.cache[timingFile] };
  // `__esModule` makes the interop hand the module over as it is, with no `default`: a bundler's view of a module with named exports.
  require.cache[timeFile] = { id: timeFile, filename: timeFile, loaded: true, exports: { __esModule: true, ...S } };
  delete require.cache[timingFile];
  try {
    const fresh = require(timingFile);
    assert.deepEqual(fresh.PRESETS, T.PRESETS);
    assert.equal(fresh.describeTiming({ every: 'day', atHour: 9, atMinute: 30 }), S.describeTiming({ every: 'day', atHour: 9, atMinute: 30 }));
  } finally {
    require.cache[timeFile] = saved.time;
    require.cache[timingFile] = saved.timing;
  }
});

test('when the next run is due, in the words of schedule-time', () => {
  const now = new Date(2026, 11, 14, 8, 0).getTime();
  assert.equal(T.describeNextRun(now + 30_000, now), 'in a minute');
  assert.equal(T.describeNextRun(now + 12 * 60_000, now), 'in 12 min');
});

test('the time of a check has its date when it was not today', () => {
  const now = at(2026, 1, 5, 8, 0).getTime();
  assert.match(T.checkTime(at(2026, 1, 5, 7, 15).toISOString(), now), /^7:15/);
  assert.match(T.checkTime(at(2026, 1, 3, 7, 15).toISOString(), now), /^Jan 3, 7:15/);
});
