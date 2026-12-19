// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The timing a window, a phone or an agent gives a scheduled task: what is checked, what is kept from the row, and the one-shot's date.
const srcPaths = require('../testing/paths');
const test = require('node:test');
const assert = require('node:assert/strict');
const { normalizeScheduleTiming: normalize } = require(srcPaths.file('src/main/schedule-input.ts'));

const row = (extra) => ({ every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, runAt: null, ...extra });
const ahead = (ms) => new Date(Date.now() + ms).toISOString();
const DAY = 24 * 60 * 60 * 1000;
const MINUTE = 60 * 1000;

test('a timing nobody named is refused', () => {
  assert.deepEqual(normalize({}), { error: 'Pick when the task runs' });
  assert.deepEqual(normalize({ every: 'sometimes' }), { error: 'Pick when the task runs' });
});

test('each preset keeps only the fields it uses, with defaults', () => {
  assert.deepEqual(normalize({ every: '15m', atHour: 3 }).timing, row({ every: '15m', atHour: null, atMinute: null }));
  assert.deepEqual(normalize({ every: 'hour' }).timing, row({ every: 'hour', atHour: null, atMinute: 0 }));
  assert.deepEqual(normalize({ every: 'hour', atMinute: '15' }).timing, row({ every: 'hour', atHour: null, atMinute: 15 }));
  assert.deepEqual(normalize({ every: 'day' }).timing, row({ every: 'day' }));
  assert.deepEqual(normalize({ every: 'weekdays', atHour: 18, atMinute: 30 }).timing, row({ every: 'weekdays', atHour: 18, atMinute: 30 }));
  assert.deepEqual(normalize({ every: 'week' }).timing, row({ every: 'week', weekday: 1 }));
  assert.deepEqual(normalize({ every: 'week', weekday: 0, atHour: null, atMinute: '' }).timing, row({ every: 'week', weekday: 0 }));
});

test('a field out of range is refused by name, and what the row has is the default', () => {
  assert.deepEqual(normalize({ every: 'hour', atMinute: 60 }), { error: 'atMinute must be between 0 and 59' });
  assert.deepEqual(normalize({ every: 'day', atHour: 24 }), { error: 'atHour must be between 0 and 23' });
  assert.deepEqual(normalize({ every: 'week', weekday: 1.5 }), { error: 'weekday must be between 0 and 6' });
  assert.deepEqual(normalize({ every: 'day', atHour: 'x' }), { error: 'atHour must be between 0 and 23' });
  assert.deepEqual(normalize({ atMinute: 45 }, row({ every: 'hour', atMinute: 5 })).timing, row({ every: 'hour', atHour: null, atMinute: 45 }));
  assert.deepEqual(normalize({}, row({ every: 'week', weekday: 4, atHour: 7 })).timing, row({ every: 'week', weekday: 4, atHour: 7 }));
});

test('a cron is kept from the row or the spec, with five fields', () => {
  assert.deepEqual(normalize({ every: 'cron', cron: ' 0 3 * * * ' }).timing, row({ every: 'cron', atHour: null, atMinute: null, cron: '0 3 * * *' }));
  assert.deepEqual(normalize({ every: 'cron' }, row({ every: 'cron', cron: '*/5 * * * *' })).timing.cron, '*/5 * * * *');
  assert.deepEqual(normalize({ every: 'cron', cron: '0 3 * *' }), { error: 'A cron schedule needs five fields' });
  assert.deepEqual(normalize({ every: 'cron' }), { error: 'A cron schedule needs five fields' });
  assert.deepEqual(normalize({ every: 'cron', cron: 5 }), { error: 'A cron schedule needs five fields' });
});

test('a one-shot has the minute of its date, in UTC text, and nothing else', () => {
  const when = ahead(2 * DAY);
  const { timing } = normalize({ every: 'once', runAt: when, atHour: 4, cron: '0 3 * * *' });
  assert.deepEqual(timing, row({ every: 'once', atHour: null, atMinute: null, runAt: new Date(Math.floor(Date.parse(when) / MINUTE) * MINUTE).toISOString() }));
  assert.equal(normalize({ every: 'once', runAt: new Date(Date.now() + 2 * DAY + 37 * 1000).toISOString() }).timing.runAt.endsWith(':00.000Z'), true, 'seconds are dropped');
});

test('a date without an offset is the computer\'s own time', () => {
  const local = new Date(Date.now() + 3 * DAY);
  const pad = (n) => String(n).padStart(2, '0');
  const text = `${local.getFullYear()}-${pad(local.getMonth() + 1)}-${pad(local.getDate())}T${pad(local.getHours())}:${pad(local.getMinutes())}`;
  const { timing } = normalize({ every: 'once', runAt: text });
  assert.equal(Date.parse(timing.runAt), new Date(local.getFullYear(), local.getMonth(), local.getDate(), local.getHours(), local.getMinutes()).getTime());
});

test('a one-shot needs a date, and one that is still to come', () => {
  assert.deepEqual(normalize({ every: 'once' }), { error: 'Pick the date and time of the run' });
  assert.deepEqual(normalize({ every: 'once', runAt: 'later' }), { error: 'Pick the date and time of the run' });
  assert.deepEqual(normalize({ every: 'once', runAt: 5 }), { error: 'Pick the date and time of the run' });
  assert.deepEqual(normalize({ every: 'once', runAt: ahead(-DAY) }), { error: 'Pick a time that is still to come' });
  assert.deepEqual(normalize({ every: 'once', runAt: new Date().toISOString() }), { error: 'Pick a time that is still to come' }, 'this minute has had its tick');
  assert.equal(normalize({ every: 'once', runAt: ahead(2 * MINUTE) }).error, undefined, 'a minute that has not begun');
});

test('a one-shot that keeps its date is not asked again, a moved one is', () => {
  const past = ahead(-5 * DAY);
  const had = row({ every: 'once', atHour: null, atMinute: null, runAt: new Date(Math.floor(Date.parse(past) / MINUTE) * MINUTE).toISOString() });
  assert.deepEqual(normalize({ name: 'only the name' }, had).timing, had, 'left out: the row\'s own');
  assert.deepEqual(normalize({ every: 'once', runAt: past }, had).timing, had, 'sent again, the same minute');
  assert.deepEqual(normalize({ every: 'once', runAt: ahead(-3 * DAY) }, had), { error: 'Pick a time that is still to come' });
  assert.equal(normalize({ every: 'once', runAt: ahead(3 * DAY) }, had).timing.runAt, new Date(Math.floor(Date.parse(ahead(3 * DAY)) / MINUTE) * MINUTE).toISOString());
  // Another timing turned into a one-shot is a new date, whatever the row said.
  assert.deepEqual(normalize({ every: 'once' }, row({ every: 'day' })), { error: 'Pick the date and time of the run' });
  assert.deepEqual(normalize({ every: 'once', runAt: past }, row({ every: 'day', runAt: had.runAt })), { error: 'Pick a time that is still to come' });
});
