// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The month calendar of scheduled tasks as data (src/common/schedule-calendar.ts), which the window draws and a paired
// device asks for.
const srcPaths = require('../testing/paths');
const { test } = require('node:test');
const assert = require('node:assert/strict');
const { buildMonth, dayKey, runsOf, startOfDay } = require(srcPaths.file('src/common/schedule-calendar.ts'));

const NOW = new Date(2026, 11, 10, 12, 0).getTime();
const DECEMBER = { year: 2026, month: 11 };
const task = (id, timing) => ({ id, name: id.toUpperCase(), enabled: true, atHour: 9, atMinute: 0, ...timing });
const month = (...tasks) => buildMonth(tasks, DECEMBER, 1, NOW);
const dayOf = (days, key) => days.find((day) => day.key === key);

test('the grid has whole weeks around the month, and says which day is today', () => {
  const days = month();
  assert.equal(days.length % 7, 0);
  assert.equal(new Date(days[0].start).getDay(), 1);
  assert.deepEqual([days[0].key, days[0].inMonth], ['2026-11-30', false]);
  assert.deepEqual(
    days.filter((day) => day.today).map((day) => day.key),
    ['2026-12-10'],
  );
  assert.equal(buildMonth([], DECEMBER, 0, NOW)[0].key, '2026-11-29');
  assert.equal(startOfDay(NOW), new Date(2026, 11, 10).getTime());
  assert.equal(dayKey(NOW), '2026-12-10');
});

test('a one-time task is on its day, planned, or missed once its time is past', () => {
  const days = month(task('next', { every: 'once', runAt: new Date(2026, 11, 20, 8, 15, 30).toISOString() }), task('past', { every: 'once', runAt: new Date(2026, 11, 2, 8, 15).toISOString() }), task('other', { every: 'once', runAt: new Date(2027, 5, 2).toISOString() }), task('none', { every: 'once' }));
  const [planned] = dayOf(days, '2026-12-20').runs;
  assert.deepEqual([planned.name, planned.state, planned.at], ['NEXT', 'planned', new Date(2026, 11, 20, 8, 15).getTime()]);
  assert.notEqual(dayOf(days, '2026-12-02').runs[0].state, 'planned');
  assert.deepEqual(
    days.flatMap((day) => day.runs.map((run) => run.scheduleId)),
    ['past', 'next'],
  );
});

test('a task that runs every few minutes is one entry for a day, from today on', () => {
  const days = month(task('often', { every: '15m' }));
  assert.equal(dayOf(days, '2026-12-09').runs.length, 0);
  const [run] = dayOf(days, '2026-12-10').runs;
  assert.equal(run.allDay, true);
  assert.ok(run.text.length > 0);
  assert.equal(dayOf(days, '2026-12-31').runs.length, 1);
});

test('the runs of a day go by time, the all-day ones first, then by name', () => {
  const days = month(task('late', { every: 'day', atHour: 18 }), task('b', { every: 'day' }), task('a', { every: 'day' }), task('often', { every: 'hour' }));
  assert.deepEqual(
    dayOf(days, '2026-12-11').runs.map((run) => run.name),
    ['OFTEN', 'A', 'B', 'LATE'],
  );
});

test('more than three runs of a task in a day are one entry that counts them', () => {
  const days = month(task('cron', { every: 'cron', cron: '0 */4 * * *' }), task('twice', { every: 'cron', cron: '0 6,18 * * *' }));
  const runs = dayOf(days, '2026-12-11').runs;
  assert.deepEqual(
    runs.filter((run) => run.scheduleId === 'cron').map((run) => [run.allDay, run.text]),
    [[true, '6 runs']],
  );
  assert.equal(runs.filter((run) => run.scheduleId === 'twice').length, 2);
});

test('a task whose timing is not known has no runs', () => {
  const [from, to] = [new Date(2026, 11, 1).getTime(), new Date(2026, 11, 31).getTime()];
  assert.deepEqual(runsOf({ id: 'x', name: 'x' }, from, to, NOW), []);
  assert.deepEqual(runsOf({ id: 'x', name: 'x', every: 'sometimes' }, from, to, NOW), []);
});
