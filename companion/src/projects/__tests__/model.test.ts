// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { expect, test } from '@jest/globals';

import { scheduleFields, scheduleSummary, type Schedule } from '../model';

test('a schedule reads as when it runs', () => {
  const s = (extra: Partial<Schedule>): Schedule => ({ id: 'x', name: 'x', prompt: '', every: 'day', atHour: 9, atMinute: 0, weekday: null, cron: null, enabled: true, cli: null, trackId: null, projectId: null, cwd: null, lastRunAt: null, ...extra });
  expect(scheduleSummary(s({ every: '15m' }))).toBe('Every 15 minutes');
  expect(scheduleSummary(s({ every: 'hour', atMinute: 5 }))).toBe('Every hour at :05');
  expect(scheduleSummary(s({ every: 'day', atHour: 9, atMinute: 30 }))).toBe('Every day at 09:30');
  expect(scheduleSummary(s({ every: 'weekdays', atHour: 18, atMinute: 0 }))).toBe('Weekdays at 18:00');
  expect(scheduleSummary(s({ every: 'week', weekday: 1, atHour: 9, atMinute: 0 }))).toBe('Mondays at 09:00');
  expect(scheduleSummary(s({ every: 'cron', cron: '0 3 * * *' }))).toBe('Cron 0 3 * * *');
  const at = new Date(2026, 11, 24, 9, 5);
  expect(scheduleSummary(s({ every: 'once', runAt: at.toISOString() }))).toBe('Once on 2026-12-24 09:05');
  expect(scheduleSummary(s({ every: 'once' }))).toBe('Once');
  expect(scheduleSummary(s({ every: 'once', runAt: 'not a date' }))).toBe('Once on not a date');
  expect(scheduleSummary(s({ enabled: false }))).toBe('Every day at 09:00 (paused)');
});

test('a one-shot keeps its date when the timing is not touched, like a cron one', () => {
  const once = { id: 's', name: 'Once', prompt: 'p', every: 'once', atHour: null, atMinute: null, weekday: null, cron: null, runAt: '2026-12-24T09:05:00.000Z', enabled: true, cli: null, trackId: null, projectId: 'p1', cwd: null, lastRunAt: null } as Schedule;
  const form = { name: 'Renamed', prompt: 'p', every: 'day' as const, time: '9:00', minute: '0', weekday: 1, trackId: null, cli: null, enabled: true };
  expect(scheduleFields(once, { ...form, timingChanged: false })).toEqual({ fields: { name: 'Renamed', prompt: 'p', trackId: null, cli: null, enabled: true } });
});

test('saving a schedule sends its timing only when it was changed, so a cron one keeps its cron', () => {
  const cron = { id: 's', name: 'Imported', prompt: 'p', every: 'cron', atHour: null, atMinute: null, weekday: null, cron: '0 */2 * * 1-5', enabled: true, cli: null, trackId: null, projectId: 'p1', cwd: null, lastRunAt: null } as Schedule;
  const form = { name: 'Renamed', prompt: 'p', every: 'day' as const, time: '9:00', minute: '0', weekday: 1, trackId: null, cli: null, enabled: true };
  expect(scheduleFields(cron, { ...form, timingChanged: false })).toEqual({ fields: { name: 'Renamed', prompt: 'p', trackId: null, cli: null, enabled: true } });
  expect(scheduleFields(cron, { ...form, timingChanged: true })).toEqual({ fields: { name: 'Renamed', prompt: 'p', trackId: null, cli: null, enabled: true, every: 'day', atHour: 9, atMinute: 0 } });
  expect(scheduleFields(undefined, { ...form, every: 'week', time: '18:30', weekday: 5, timingChanged: false }).fields).toMatchObject({ every: 'week', atHour: 18, atMinute: 30, weekday: 5 });
  expect(scheduleFields(undefined, { ...form, every: 'hour', minute: '15', timingChanged: false }).fields).toMatchObject({ every: 'hour', atMinute: 15 });
  expect(scheduleFields(undefined, { ...form, every: '15m', timingChanged: false }).fields).toMatchObject({ every: '15m' });
  expect(scheduleFields(undefined, { ...form, time: '25:00', timingChanged: false })).toEqual({ error: 'Write the time as 9:30' });
  expect(scheduleFields(undefined, { ...form, every: 'hour', minute: '61', timingChanged: false })).toEqual({ error: 'The minute goes from 0 to 59' });
  expect(scheduleFields(undefined, { ...form, name: ' ', timingChanged: false })).toEqual({ error: 'A schedule needs a name and a prompt' });
});
