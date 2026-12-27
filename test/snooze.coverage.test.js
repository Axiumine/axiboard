// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Runs shared/src/snooze.ts itself (test/snooze.test.js runs its classic copy).
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { MAX_TIMEOUT_MS, projectSnoozed, projectWokeAt, nextWakeDelayMs, resolveSnoozePresets, snoozeWakeDescription, toLocalInputValue } = require(srcPaths.file('shared/src/snooze.ts'));

const NOW = Date.parse('2026-09-08T12:00:00.000Z');
const FUTURE = '2026-09-09T09:00:00.000Z';
const PAST = '2026-09-08T10:00:00.000Z';
const clock = (d) => d.toLocaleTimeString(undefined, { hour: 'numeric', minute: '2-digit' });

test('projectSnoozed hides a project until its wake time, unless a session needs the user', () => {
  assert.equal(projectSnoozed({ snoozedUntil: FUTURE }, NOW), true);
  assert.equal(projectSnoozed({ snoozedUntil: FUTURE }, NOW, true), false, 'attention wakes it');
  assert.equal(projectSnoozed({ snoozedUntil: PAST }, NOW), false);
  assert.equal(projectSnoozed({ snoozedUntil: FUTURE, status: 'done' }, NOW), false);
  assert.equal(projectSnoozed({ snoozedUntil: null }, NOW), false);
  assert.equal(projectSnoozed({ snoozedUntil: 'not a date' }, NOW), false);
  assert.equal(projectSnoozed(null, NOW), false);
  assert.equal(projectSnoozed(undefined, NOW), false);
});

test('projectWokeAt gives the wake time of a snooze that ran out', () => {
  assert.equal(projectWokeAt({ snoozedUntil: PAST }, NOW), PAST);
  assert.equal(projectWokeAt({ snoozedUntil: FUTURE }, NOW), null);
  assert.equal(projectWokeAt({ snoozedUntil: PAST, status: 'done' }, NOW), null);
  assert.equal(projectWokeAt({}, NOW), null);
  assert.equal(projectWokeAt(null, NOW), null);
});

test('nextWakeDelayMs is the delay to the earliest wake, with a slack, clamped to the timer limit', () => {
  const soon = new Date(NOW + 1000).toISOString();
  const later = new Date(NOW + 5000).toISOString();
  assert.equal(nextWakeDelayMs([{ snoozedUntil: later }, { snoozedUntil: soon }], NOW), 1250, 'a later one does not replace the earliest');
  assert.equal(nextWakeDelayMs([{ snoozedUntil: soon }, { snoozedUntil: later }], NOW), 1250);
  assert.equal(nextWakeDelayMs([{ snoozedUntil: soon, status: 'done' }, { snoozedUntil: PAST }, {}], NOW), null);
  assert.equal(nextWakeDelayMs([], NOW), null);
  assert.equal(nextWakeDelayMs(null, NOW), null);
  assert.equal(nextWakeDelayMs(undefined, NOW), null);
  assert.equal(nextWakeDelayMs([{ snoozedUntil: new Date(NOW + 400 * 24 * 3600 * 1000).toISOString() }], NOW), MAX_TIMEOUT_MS);
});

test('resolveSnoozePresets offers the evening only when it is over an hour away', () => {
  const morning = new Date(2026, 8, 8, 9, 0, 0, 0); // a Tuesday
  const presets = resolveSnoozePresets(morning);
  assert.deepEqual(
    presets.map((p) => p.id),
    ['hour', 'three-hours', 'evening', 'tomorrow', 'next-week'],
  );
  assert.equal(presets[0].snoozedUntil, new Date(2026, 8, 8, 10, 0).toISOString());
  assert.equal(presets[0].whenLabel, clock(new Date(2026, 8, 8, 10, 0)));
  assert.equal(presets[2].snoozedUntil, new Date(2026, 8, 8, 18, 0).toISOString());
  assert.equal(presets[3].snoozedUntil, new Date(2026, 8, 9, 9, 0).toISOString());
  assert.equal(presets[4].snoozedUntil, new Date(2026, 8, 14, 9, 0).toISOString(), 'the coming Monday');

  const lateAfternoon = resolveSnoozePresets(new Date(2026, 8, 8, 17, 30, 0, 0));
  assert.deepEqual(
    lateAfternoon.map((p) => p.id),
    ['hour', 'three-hours', 'tomorrow', 'next-week'],
  );
});

test('resolveSnoozePresets moves Next week past a Monday-to-be on a Sunday, and uses the clock by default', () => {
  const sunday = resolveSnoozePresets(new Date(2026, 8, 13, 9, 0, 0, 0));
  assert.equal(sunday.at(-1).snoozedUntil, new Date(2026, 8, 21, 9, 0).toISOString(), 'the Monday after tomorrow');
  const monday = resolveSnoozePresets(new Date(2026, 8, 14, 9, 0, 0, 0));
  assert.equal(monday.at(-1).snoozedUntil, new Date(2026, 8, 21, 9, 0).toISOString(), 'a Monday: the next one');
  assert.equal(resolveSnoozePresets().at(0).id, 'hour');
});

test('snoozeWakeDescription says the day only when it is not today', () => {
  const now = new Date(2026, 8, 8, 12, 0, 0, 0);
  const at = (d, h) => new Date(2026, 8, d, h, 0, 0, 0).toISOString();
  assert.equal(snoozeWakeDescription(at(8, 18), now), clock(new Date(2026, 8, 8, 18)));
  assert.equal(snoozeWakeDescription(at(9, 9), now), `tomorrow ${clock(new Date(2026, 8, 9, 9))}`);
  const thursday = new Date(2026, 8, 10, 9).toLocaleDateString(undefined, { weekday: 'short' });
  assert.equal(snoozeWakeDescription(at(10, 9), now), `${thursday} ${clock(new Date(2026, 8, 10, 9))}`);
  const date = new Date(2026, 8, 20, 9).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
  assert.equal(snoozeWakeDescription(at(20, 9), now), `${date}, ${clock(new Date(2026, 8, 20, 9))}`);
  assert.equal(snoozeWakeDescription(at(1, 9), now).includes(','), true, 'a past day: the date');
  assert.equal(snoozeWakeDescription('nope', now), '');
  assert.equal(typeof snoozeWakeDescription(new Date().toISOString()), 'string', 'now defaults to the clock');
});

test('toLocalInputValue is the local time at minute precision, zero padded', () => {
  assert.equal(toLocalInputValue(new Date(2026, 0, 2, 3, 4, 59)), '2026-01-02T03:04');
  assert.equal(toLocalInputValue(new Date(2026, 10, 12, 13, 14)), '2026-11-12T13:14');
});
