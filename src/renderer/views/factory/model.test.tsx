// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test } from 'vitest';
import { BOARD_COLUMNS, columnsOf, formatAge, formatCost, needsYou, reviewChips } from './model';
import { NOW, makeJob } from './factory.scenarios';

describe('the board columns', () => {
  test('are in the order of the pipeline', () => {
    expect(BOARD_COLUMNS.map(column => column.key)).toEqual(['queued', 'intake', 'spec', 'build', 'review', 'pr', 'done']);
  });

  test('columnsOf puts a job in its column, the last updated first, and leaves the inbox out', () => {
    const old = makeJob({ id: 'a', stage: 'build', updatedAt: '2026-12-18T09:00:00.000Z' });
    const fresh = makeJob({ id: 'b', stage: 'gate', updatedAt: '2026-12-18T11:00:00.000Z' });
    const done = makeJob({ id: 'c', stage: 'merged' });
    const waiting = [makeJob({ id: 'd', stage: 'needs-info' }), makeJob({ id: 'e', stage: 'needs-human' })];
    const columns = columnsOf([old, fresh, done, ...waiting]);
    expect(columns).toHaveLength(7);
    expect(columns.find(column => column.key === 'build')?.jobs.map(job => job.id)).toEqual(['b', 'a']);
    expect(columns.find(column => column.key === 'done')?.jobs.map(job => job.id)).toEqual(['c']);
    expect(columns.flatMap(column => column.jobs)).toHaveLength(3);
  });
});

describe('needsYou', () => {
  test('keeps needs-info and needs-human, the oldest first', () => {
    const jobs = [
      makeJob({ id: 'new', stage: 'needs-human', updatedAt: '2026-12-18T11:00:00.000Z' }),
      makeJob({ id: 'build', stage: 'build' }),
      makeJob({ id: 'old', stage: 'needs-info', updatedAt: '2026-12-18T08:00:00.000Z' }),
    ];
    expect(needsYou(jobs).map(job => job.id)).toEqual(['old', 'new']);
  });
});

describe('formatCost', () => {
  test('dollars with cents, a floor under a cent, and zero', () => {
    expect(formatCost(0.42)).toBe('$0.42');
    expect(formatCost(12)).toBe('$12.00');
    expect(formatCost(0.004)).toBe('<$0.01');
    expect(formatCost(0)).toBe('$0');
  });
});

describe('formatAge', () => {
  const ago = (ms: number): string => new Date(NOW - ms).toISOString();
  test('just now, minutes, hours and days', () => {
    expect(formatAge(ago(20_000), NOW)).toBe('just now');
    expect(formatAge(ago(5 * 60_000), NOW)).toBe('5m');
    expect(formatAge(ago(2 * 3_600_000 + 5000), new Date(NOW))).toBe('2h');
    expect(formatAge(ago(3 * 86_400_000), NOW)).toBe('3d');
  });

  test('a date in the future or one that cannot be read is just now', () => {
    expect(formatAge(ago(-60_000), NOW)).toBe('just now');
    expect(formatAge('not a date', NOW)).toBe('just now');
  });
});

describe('reviewChips', () => {
  test('only the routed roles, in the order code, security, ux, ui', () => {
    const job = makeJob({ reviewers: { ui: 'sonnet', code: 'opus', security: 'opus' }, reviews: { code: 'PASS', ui: 'CHANGES' } });
    expect(reviewChips(job)).toEqual([{ role: 'code', state: 'PASS' }, { role: 'security', state: 'pending' }, { role: 'ui', state: 'CHANGES' }]);
    expect(reviewChips(makeJob())).toEqual([]);
  });
});
