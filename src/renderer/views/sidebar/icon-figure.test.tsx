// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number in the lower part of an icon (shared/src/icon-figure.ts), and the
// share of the memory the Task Manager's icon shows.
import { expect, test } from 'vitest';
import { FIGURE, figureShape, ramShare } from '../../../../shared/src/icon-figure';
import type { UsageData } from '../../../../shared/src/usage-chart';

test('a short number leaves the icon at its sides, the same at both', () => {
  const one = figureShape('3');
  const two = figureShape('12');
  expect([one.fitted, two.fitted]).toEqual([false, false]);
  expect(two.side).toBeGreaterThan(0);
  expect(one.side).toBeGreaterThan(two.side);
  expect(one.side).toBeLessThan(0.5);
});

test('a long one takes the whole width, squeezed to the box', () => {
  for (const text of ['1.11.0', '100%', '10/12', '1.11.0-test.1']) expect(figureShape(text), text).toEqual({ fitted: true, side: 0 });
});

test('one that just fits is not squeezed, and the icon gives way to all of it', () => {
  expect(figureShape('19%')).toEqual({ fitted: false, side: 0 });
});

test('the number stays in the box', () => {
  expect(FIGURE.baseline).toBeLessThanOrEqual(FIGURE.box);
  expect(FIGURE.top).toBeLessThan(FIGURE.baseline - FIGURE.fontSize * 0.7);
});

test('the share of the memory Axiboard and its sessions use', () => {
  const GB = 1024 ** 3;
  const measured = (data: object) => ramShare(data as UsageData);
  expect(measured({ totalMemBytes: 64 * GB, app: { rssBytes: 2 * GB }, owners: [{ kind: 'session', id: 'a', rssBytes: 10 * GB }] })).toBe('19%');
  expect(measured({ totalMemBytes: 64 * GB, axiboard: { rssBytes: GB, processCount: 3 }, owners: [] })).toBe('1.6%');
  expect(measured({ owners: [] })).toBe('');
  expect(ramShare(null)).toBe('');
});
