// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The typed view of common/schedule-time: each accessor answers what the module itself answers.
import { expect, test, vi } from 'vitest';
import * as ScheduleTimeModule from '../../../common/schedule-time';
import { describeNextRun, describeTiming, nextDueAt, presets, weekdays } from './schedule-time-globals';
import { must } from '../../../../testing/must';
import { narrowed } from '../../../common/narrow';
import { fieldsOf, isList } from '../../../common/unknown-values';

const module: { default?: unknown } = ScheduleTimeModule;
const api = fieldsOf(module.default ?? module);

test("the presets are the module's own list and the one-shot, and the weekdays are its own", () => {
  expect(presets()).toEqual([...narrowed(api.PRESETS, isList, 'the presets of the module'), { every: 'once', label: 'Once' }]);
  expect(presets().length).toBeGreaterThan(1);
  expect(weekdays()).toBe(api.WEEKDAYS);
  expect(weekdays()).toHaveLength(7);
});

test('the next due time of a daily schedule is the next 09:30 after now', () => {
  const from = Date.UTC(2026, 0, 5, 8, 0);
  const due = nextDueAt({ every: 'day', atHour: 9, atMinute: 30 }, from);
  expect(due).not.toBeNull();
  expect(must(due)).toBeGreaterThan(from);
  expect(must(due) - from).toBeLessThanOrEqual(24 * 3600 * 1000);
});

test('a schedule without a timing never comes due', () => {
  expect(nextDueAt(null, Date.now())).toBeNull();
});

test('the timing and the next run are described in words', () => {
  expect(describeTiming({ every: 'day', atHour: 9, atMinute: 30 })).toBe('every day at 9:30 AM');
  const now = Date.UTC(2026, 0, 5, 8, 0);
  expect(describeNextRun(now + 5 * 60 * 1000, now)).toMatch(/\S/);
});

test('a module namespace without a default export is read as the API itself', async () => {
  vi.resetModules();
  vi.doMock('../../../common/schedule-time', () => ({
    default: undefined,
    PRESETS: [{ every: '15m', label: 'Every 15 minutes' }],
    EVERY_VALUES: new Set(['15m']),
    WEEKDAYS: ['Sun'],
    nextDueAt: () => 42,
    describeNextRun: () => 'soon',
    describeTiming: () => 'often',
  }));
  const fresh = await import('./schedule-time-globals');
  expect(fresh.presets()).toEqual([
    { every: '15m', label: 'Every 15 minutes' },
    { every: 'once', label: 'Once' },
  ]);
  expect(fresh.weekdays()).toEqual(['Sun']);
  expect(fresh.nextDueAt({}, 0)).toBe(42);
  expect(fresh.describeNextRun(1, 0)).toBe('soon');
  expect(fresh.describeTiming({})).toBe('often');
  vi.doUnmock('../../../common/schedule-time');
});
