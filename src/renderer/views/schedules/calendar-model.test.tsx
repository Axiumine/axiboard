// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The calendar of scheduled tasks as data: the grid of a month, and where each kind of task lands in it.
import { afterEach, expect, test, vi } from 'vitest';
import { buildMonth, dayKey, firstWeekday, runsOf, startOfDay } from './calendar-model';
import type { CalendarDay, CalendarSchedule } from './calendar-model';
import { must } from '../../../../testing/must';

// Tuesday 15 December 2026, 10:00, in the computer's own time.
const NOW = new Date(2026, 11, 15, 10, 0, 0).getTime();
const at = (month: number, day: number, hour = 0, minute = 0): number => new Date(2026, month - 1, day, hour, minute).getTime();
const task = (extra: Partial<CalendarSchedule> & { every: string }): CalendarSchedule => ({ id: extra.every, name: extra.every, atHour: 9, atMinute: 0, ...extra });
const month = (schedules: CalendarSchedule[], firstDay = 1, year = 2026, m = 11): CalendarDay[] => buildMonth(schedules, { year, month: m }, firstDay, NOW);
const day = (days: CalendarDay[], key: string): CalendarDay => must(days.find((d) => d.key === key));
const keysWithRuns = (days: CalendarDay[]): string[] => days.filter((d) => d.runs.length).map((d) => d.key);

afterEach(() => {
  vi.unstubAllGlobals();
});

test('a month grid is whole weeks, from the first day of the week on or before the 1st', () => {
  const monday = month([]);
  expect(monday).toHaveLength(35);
  expect([monday[0]?.key, monday[34]?.key]).toEqual(['2026-11-30', '2027-01-03']);
  expect(monday.filter((d) => d.inMonth)).toHaveLength(31);
  expect(month([], 0)[0]?.key).toBe('2026-11-29');
  expect(month([], 6)[0]?.key).toBe('2026-11-28');
  expect(month([], 1, 2027, 1)).toHaveLength(28);
  expect(month([], 1, 2026, 7)).toHaveLength(42);
  expect(month([], 1, 2026, 0)[0]?.key).toBe('2025-12-29');
});

test('a day has its number, whether it is in the month, and whether it is today', () => {
  const days = month([]);
  expect(days[0]).toMatchObject({ key: '2026-11-30', day: 30, inMonth: false, today: false, runs: [] });
  expect(day(days, '2026-12-15')).toMatchObject({ day: 15, inMonth: true, today: true });
  expect(days.filter((d) => d.today)).toHaveLength(1);
  expect(startOfDay(NOW)).toBe(at(12, 15));
  expect(dayKey(at(1, 5, 23, 59))).toBe('2026-01-05');
});

test('a one-time task is on its day, planned, done or missed', () => {
  const planned = task({ id: 'p', name: 'Planned', every: 'once', runAt: new Date(at(12, 24, 9, 30)).toISOString() });
  const done = task({ id: 'd', name: 'Done', every: 'once', runAt: new Date(at(12, 10, 8, 0)).toISOString(), lastRunAt: new Date(at(12, 10, 8, 0) + 5000).toISOString() });
  const missed = task({ id: 'm', name: 'Missed', every: 'once', runAt: new Date(at(12, 12, 8, 0)).toISOString() });
  const far = task({ id: 'f', name: 'Far', every: 'once', runAt: new Date(at(3, 1, 8, 0)).toISOString() });
  const noDate = task({ id: 'n', name: 'No date', every: 'once' });
  const days = month([planned, done, missed, far, noDate]);
  expect(day(days, '2026-12-24').runs).toEqual([{ scheduleId: 'p', name: 'Planned', at: at(12, 24, 9, 30), allDay: false, state: 'planned', text: '' }]);
  expect(day(days, '2026-12-10').runs.map((r) => r.state)).toEqual(['done']);
  expect(day(days, '2026-12-12').runs.map((r) => r.state)).toEqual(['missed']);
  expect(keysWithRuns(days)).toEqual(['2026-12-10', '2026-12-12', '2026-12-24']);
});

test('a task that runs each day is on each day from now, and not on the days gone by', () => {
  const days = month([task({ every: 'day' })]);
  expect(day(days, '2026-12-15').runs).toEqual([]);
  expect(keysWithRuns(days).slice(0, 2)).toEqual(['2026-12-16', '2026-12-17']);
  expect(keysWithRuns(days)).toHaveLength(19);
  expect(day(days, '2026-12-16').runs[0]).toMatchObject({ at: at(12, 16, 9, 0), allDay: false, state: 'planned' });
  expect(keysWithRuns(month([task({ every: 'day', atHour: 11 })]))[0]).toBe('2026-12-15');
});

test('weekday and weekly tasks keep to their days', () => {
  const weekdays = keysWithRuns(month([task({ every: 'weekdays' })]));
  expect(weekdays).toHaveLength(13);
  expect(weekdays).not.toContain('2026-12-19');
  expect(weekdays).not.toContain('2026-12-20');
  expect(keysWithRuns(month([task({ every: 'week', weekday: 1 })]))).toEqual(['2026-12-21', '2026-12-28']);
});

test('a task that runs every few minutes or every hour is one entry for each day that still has a run', () => {
  const quarter = month([task({ every: '15m', name: 'Often' })]);
  expect(keysWithRuns(quarter)[0]).toBe('2026-12-15');
  expect(day(quarter, '2026-12-15').runs).toEqual([{ scheduleId: '15m', name: 'Often', at: at(12, 15), allDay: true, state: 'planned', text: 'every 15 minutes' }]);
  expect(day(quarter, '2026-12-14').runs).toEqual([]);
  expect(day(month([task({ every: 'hour', atMinute: 30 })]), '2026-12-31').runs[0]).toMatchObject({ allDay: true, text: 'every hour at :30' });
  // Past the last run of today, today has none.
  const late = buildMonth([task({ every: 'hour', atMinute: 30 })], { year: 2026, month: 11 }, 1, at(12, 15, 23, 45));
  expect(day(late, '2026-12-15').runs).toEqual([]);
  expect(day(late, '2026-12-16').runs).toHaveLength(1);
});

test('a task with many runs in a day is one entry for the day, and a few are listed one by one', () => {
  const few = month([task({ every: 'cron', cron: '0,20,40 9 * * *' })]);
  expect(day(few, '2026-12-16').runs.map((r) => r.at)).toEqual([at(12, 16, 9, 0), at(12, 16, 9, 20), at(12, 16, 9, 40)]);
  const many = month([task({ every: 'cron', cron: '*/10 9 * * *', name: 'Busy' })]);
  expect(day(many, '2026-12-16').runs).toEqual([{ scheduleId: 'cron', name: 'Busy', at: at(12, 16, 9, 0), allDay: true, state: 'planned', text: '6 runs' }]);
});

test('a task that runs every minute is read for a while only', () => {
  const every = month([task({ every: 'cron', cron: '* * * * *' })]);
  expect(day(every, '2026-12-15').runs).toEqual([expect.objectContaining({ allDay: true, text: '400 runs' })]);
  expect(day(every, '2026-12-20').runs).toEqual([]);
  expect(runsOf(task({ every: 'cron', cron: '* * * * *' }), at(12, 15), at(12, 31), NOW)).toHaveLength(400);
});

test('a day lists the all-day entries first, then the runs by time, then by name', () => {
  const days = month([
    task({ id: 'b', name: 'Beta', every: 'once', runAt: new Date(at(12, 24, 9, 0)).toISOString() }),
    task({ id: 'a', name: 'Alpha', every: 'once', runAt: new Date(at(12, 24, 9, 0)).toISOString() }),
    task({ id: 'e', name: 'Early', every: 'once', runAt: new Date(at(12, 24, 7, 0)).toISOString() }),
    task({ id: 'q', name: 'Often', every: '30m' }),
  ]);
  expect(day(days, '2026-12-24').runs.map((r) => r.name)).toEqual(['Often', 'Early', 'Alpha', 'Beta']);
});

test('a task of a timing that is not known has no runs', () => {
  expect(runsOf({ id: 'x', name: 'x', every: 'sometimes' }, at(12, 1), at(12, 31), NOW)).toEqual([]);
  expect(runsOf({ id: 'x', name: 'x' }, at(12, 1), at(12, 31), NOW)).toEqual([]);
});

test('the first day of the week comes from the locale, Monday when the browser does not say', () => {
  expect(firstWeekday('en-US')).toBe(0);
  expect(firstWeekday('en-GB')).toBe(1);
  expect(firstWeekday()).toBe(0);
  vi.stubGlobal('Intl', {
    ...Intl,
    Locale: class {
      weekInfo = { firstDay: 6 };
    },
  });
  expect(firstWeekday('xx')).toBe(6);
  vi.stubGlobal('Intl', {
    ...Intl,
    Locale: vi.fn(function Locale() {
      return {};
    }),
  });
  expect(firstWeekday('xx')).toBe(1);
});
