// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The times and the days of the Overview (shared/src/overview/when.ts): in one order everywhere, by the calendar of
// where the app runs, and right across midnight and on the days of 23 and of 25 hours.
const { test, afterEach } = require('node:test');
const assert = require('node:assert/strict');

const When = require('../shared/src/overview/when');
const { NOW, HOUR, MINUTE, DAY } = require('../testing/overview-rig');

afterEach(() => {
  process.env.TZ = 'UTC';
});
/** A time of the calendar of the zone that is set. */
const at = (...parts) => new Date(...parts).getTime();

test('how long ago something was, in one unit; nothing for a time nobody can read', () => {
  const texts = [30_000, 5 * MINUTE, 59 * MINUTE, 2 * HOUR, 23 * HOUR, 3 * DAY].map((ms) => When.agoText(NOW - ms, NOW));
  assert.deepEqual(texts, ['just now', '5m', '59m', '2h', '23h', '3d']);
  assert.equal(When.agoText(new Date(NOW - HOUR).toISOString(), NOW), '1h');
  assert.deepEqual(
    [null, undefined, '', 'soon', NaN].map((time) => When.agoText(time, NOW)),
    ['', '', '', '', ''],
  );
});

test('after a verb: just now, ago, yesterday', () => {
  assert.equal(When.pastText(NOW - 30_000, NOW), 'just now');
  assert.equal(When.pastText(NOW - 5 * MINUTE, NOW), '5m ago');
  assert.equal(When.pastText(NOW - 24 * HOUR, NOW), 'yesterday');
  assert.equal(When.pastText(NOW - 2 * DAY, NOW), '2d ago');
  assert.equal(When.pastText(null, NOW), '');
  // Yesterday evening is hours ago while it is still this night.
  const night = at(2026, 11, 23, 1, 0);
  assert.equal(When.pastText(at(2026, 11, 22, 22, 0), night), '3h ago');
  assert.equal(When.pastText(at(2026, 11, 22, 12, 0), night), 'yesterday');
});

test('a time of today is an hour, of another day has its day, the month first', () => {
  assert.equal(When.clockText(at(2026, 11, 23, 9, 5), NOW), '09:05');
  assert.equal(When.clockText(at(2026, 11, 22, 23, 59), NOW), 'Dec 22, 23:59');
  assert.equal(When.clockText(at(2026, 11, 24, 0, 0), NOW), 'Dec 24, 00:00');
});

test('what is to come: later today, tomorrow, a day of this week, a date', () => {
  assert.equal(When.dueText(at(2026, 11, 23, 19, 0), NOW), '19:00');
  assert.equal(When.dueText(at(2026, 11, 24, 0, 0), NOW), 'tomorrow 00:00');
  assert.equal(When.dueText(at(2026, 11, 25, 8, 30), NOW), 'Fri 08:30');
  assert.equal(When.dueText(at(2026, 11, 29, 8, 30), NOW), 'Tue 08:30');
  assert.equal(When.dueText(at(2026, 11, 30, 8, 30), NOW), 'Dec 30, 08:30');
  assert.equal(When.dueText(at(2026, 11, 22, 8, 30), NOW), 'Dec 22, 08:30');
});

test('when a quota comes back: the hour within a day, then the day, then the date', () => {
  assert.equal(When.resetText(NOW + 5 * HOUR, NOW), '19:05');
  assert.equal(When.resetText(NOW + 24 * HOUR - 1, NOW), '14:04');
  assert.equal(When.resetText(NOW + 24 * HOUR, NOW), 'Thu');
  assert.equal(When.resetText(at(2026, 11, 29, 23, 0), NOW), 'Tue');
  assert.equal(When.resetText(at(2026, 11, 30, 1, 0), NOW), 'Dec 30');
});

test('a day has the month first wherever it is written, and its year when it is another one', () => {
  assert.equal(When.dateText(NOW, NOW), 'Dec 23');
  assert.equal(When.dateText(at(2025, 11, 23, 12), NOW), 'Dec 23, 2025');
  assert.equal(When.dayText('2026-12-23'), 'Wed, Dec 23');
  assert.equal(When.dayText('2026-01-01'), 'Thu, Jan 1');
  assert.equal(When.monthOf(new Date(NOW)), 'Dec');
});

test('the day of a date is the same in every zone, and that of a time is the one of where the app runs', () => {
  for (const zone of ['Pacific/Auckland', 'America/Los_Angeles', 'Pacific/Kiritimati', 'Pacific/Pago_Pago']) {
    process.env.TZ = zone;
    assert.equal(When.dayText('2026-12-23'), 'Wed, Dec 23', zone);
  }
  // 14:05 of London is the 24th in Auckland.
  process.env.TZ = 'Pacific/Auckland';
  assert.equal(When.dateText(NOW, NOW), 'Dec 24');
  assert.equal(When.clockText(NOW - 2 * HOUR, NOW), '01:05');
  assert.equal(When.clockText(NOW - 4 * HOUR, NOW), 'Dec 23, 23:05');
});

test('on the days of 23 and of 25 hours tomorrow is still tomorrow, and yesterday yesterday', () => {
  process.env.TZ = 'Europe/Rome';
  // The clocks go forward in the night of March 29, 2026, and back in that of October 25.
  assert.equal(When.dueText(at(2026, 2, 29, 23, 30), at(2026, 2, 28, 23, 45)), 'tomorrow 23:30');
  assert.equal(When.dueText(at(2026, 2, 30, 0, 15), at(2026, 2, 28, 23, 45)), 'Mon 00:15');
  assert.equal(When.dueText(at(2026, 9, 25, 0, 10), at(2026, 9, 24, 0, 5)), 'tomorrow 00:10');
  assert.equal(When.dueText(at(2026, 9, 26, 0, 10), at(2026, 9, 25, 0, 5)), 'tomorrow 00:10');
  assert.equal(When.dueText(at(2026, 9, 25, 23, 50), at(2026, 9, 25, 0, 5)), '23:50');
  assert.equal(When.pastText(at(2026, 2, 28, 12, 0), at(2026, 2, 29, 12, 0)), 'yesterday');
  assert.equal(When.pastText(at(2026, 9, 24, 13, 0), at(2026, 9, 25, 23, 0)), 'yesterday');
  // Seven days on is a date, though the hours are one less than seven times twenty-four.
  assert.equal(When.dueText(at(2026, 3, 4, 9, 0), at(2026, 2, 28, 9, 0)), 'Apr 4, 09:00');
});

test('the weeks under a chart say their month where it changes', () => {
  const weeks = [
    ['Nov', 3],
    ['Nov', 10],
    ['Nov', 17],
    ['Nov', 24],
    ['Dec', 1],
    ['Dec', 8],
  ].map(([month, day]) => ({ month, day }));
  const labels = (list) => list.map((week, i) => When.weekLabel(week, list[i - 1], list[i + 1]));
  assert.deepEqual(labels(weeks), ['Nov 3', '10', '17', '24', 'Dec 1', '8']);
  // The first leaves its month to the next: two names in a row have no room.
  assert.deepEqual(labels(weeks.slice(3)), ['24', 'Dec 1', '8']);
  assert.deepEqual(labels(weeks.slice(5)), ['Dec 8']);
});

test('a date that is no date is left empty rather than made up', () => {
  assert.equal(When.monthOf(new Date(NaN)), '');
  assert.equal(When.resetText(NaN, NOW).includes('undefined'), false);
  assert.equal(When.dueText(NaN, NOW).includes('undefined'), false);
  assert.equal(When.dayText('one day').includes('undefined'), false);
});
