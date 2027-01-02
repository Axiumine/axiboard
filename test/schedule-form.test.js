// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
const test = require('node:test');
const assert = require('node:assert/strict');
const { scheduleSummary, skippedStarts, scheduleFields, dateText, defaultDate } = require('../shared/src/schedule-form.ts');

const schedule = (more) => ({ id: 's', name: 'n', prompt: 'p', every: 'day', atHour: 9, atMinute: 30, weekday: null, cron: null, enabled: true, ...more });
const form = (more) => ({ name: ' Nightly ', prompt: ' Do it ', every: 'day', time: '9:30', minute: '5', weekday: 2, trackId: null, cli: null, enabled: true, timingChanged: true, ...more });
const local = (...parts) => new Date(...parts).toISOString();

test('how the timing of a task reads', () => {
  assert.equal(scheduleSummary(schedule({ every: '15m' })), 'Every 15 minutes');
  assert.equal(scheduleSummary(schedule({ every: '30m' })), 'Every 30 minutes');
  assert.equal(scheduleSummary(schedule({ every: 'hour', atMinute: null })), 'Every hour at :00');
  assert.equal(scheduleSummary(schedule({ atHour: null })), 'Every day at 09:30');
  assert.equal(scheduleSummary(schedule({ every: 'weekdays' })), 'Weekdays at 09:30');
  assert.equal(scheduleSummary(schedule({ every: 'week' })), 'Mondays at 09:30');
  assert.equal(scheduleSummary(schedule({ every: 'week', weekday: 6 })), 'Saturdays at 09:30');
  assert.equal(scheduleSummary(schedule({ every: 'cron', cron: '1 * * * *' })), 'Cron 1 * * * *');
  assert.equal(scheduleSummary(schedule({ every: 'cron' })), 'Cron');
  assert.equal(scheduleSummary(schedule({ every: 'once' })), 'Once');
  assert.equal(scheduleSummary(schedule({ every: 'once', runAt: local(2026, 11, 24, 9, 30) })), 'Once on 2026-12-24 09:30');
  assert.equal(scheduleSummary(schedule({ every: 'once', runAt: 'soon' })), 'Once on soon');
  assert.equal(scheduleSummary(schedule({ every: 'other' })), 'other');
  assert.equal(scheduleSummary(schedule({ condition: {}, enabled: false })), 'Every day at 09:30, only when something changed (paused)');
});

test('a new one-time task starts on a whole hour at least half an hour away', () => {
  assert.equal(defaultDate(new Date(2026, 11, 24, 9, 10).getTime()), '2026-12-24 10:00');
  assert.equal(defaultDate(new Date(2026, 11, 24, 9, 31).getTime()), '2026-12-24 11:00');
  assert.match(defaultDate(), /^\d{4}-\d\d-\d\d \d\d:00$/);
  assert.equal(dateText(local(2026, 0, 2, 3, 4)), '2026-01-02 03:04');
  assert.match(dateText(null), /:00$/);
});

test('what is sent for each timing', () => {
  const base = { name: 'Nightly', prompt: 'Do it', trackId: null, cli: null, enabled: true };
  assert.deepEqual(scheduleFields(undefined, form()), { fields: { ...base, every: 'day', atHour: 9, atMinute: 30 } });
  assert.deepEqual(scheduleFields(undefined, form({ every: 'weekdays', time: '7', catchUp: true })).fields, { ...base, catchUp: true, every: 'weekdays', atHour: 7, atMinute: 0 });
  assert.equal(scheduleFields(undefined, form({ every: 'week' })).fields.weekday, 2);
  assert.deepEqual(scheduleFields(undefined, form({ every: 'hour' })).fields, { ...base, every: 'hour', atMinute: 5 });
  assert.deepEqual(scheduleFields(undefined, form({ every: '15m' })).fields, { ...base, every: '15m' });
  assert.deepEqual(scheduleFields(undefined, form({ every: '30m' })).fields, { ...base, every: '30m' });
  assert.equal(scheduleFields(undefined, form({ every: 'once', date: '2026-12-24 9:30' })).fields.runAt, local(2026, 11, 24, 9, 30));
  assert.deepEqual(scheduleFields(schedule(), form({ timingChanged: false })), { fields: base });
  assert.equal(scheduleFields(schedule(), form()).fields.every, 'day');
});

test('what is wrong with a form is said', () => {
  const error = (more) => scheduleFields(undefined, form(more)).error;
  assert.equal(error({ name: ' ' }), 'A schedule needs a name and a prompt');
  assert.equal(error({ prompt: '' }), 'A schedule needs a name and a prompt');
  for (const date of [undefined, 'tomorrow', '2026-02-30 09:00', '2026-12-24 25:00']) assert.equal(error({ every: 'once', date }), 'Write the date as 2026-12-24 09:30');
  for (const minute of ['60', 'x', '100']) assert.equal(error({ every: 'hour', minute }), 'The minute goes from 0 to 59');
  for (const time of ['24:00', '9:99', 'noon']) assert.equal(error({ time }), 'Write the time as 9:30');
});

test('each start that did not happen is a line, with how many in a row said the same', () => {
  const at = local(2027, 0, 2, 9, 5);
  const skips = [
    { at, text: 'Waits for your yes', times: 2 },
    { at, text: 'nothing new', times: 1 },
  ];
  assert.deepEqual(skippedStarts(schedule({ skips })), ['2027-01-02 09:05: Waits for your yes (2 times in a row)', '2027-01-02 09:05: nothing new']);
  assert.deepEqual(skippedStarts(schedule()), []);
});
