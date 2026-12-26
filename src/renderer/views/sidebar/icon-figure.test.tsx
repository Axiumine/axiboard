// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The number in the lower part of an icon (shared/src/icon-figure.ts), and the
// share of the memory the Task Manager's icon shows.
import { expect, test } from 'vitest';
import { FIGURE, figureShape, ramShare } from '../../../../shared/src/icon-figure';
import type { UsageData } from '../../../../shared/src/usage-chart';
import { unchecked } from '../../../../testing/stand-in';

test('a short number leaves the icon at its sides, the same at both', () => {
  const one = figureShape('3');
  const two = figureShape('12');
  expect(two.width).toBeCloseTo(one.width * 2);
  expect(two.width).toBeLessThan(1);
  expect(two.side).toBeGreaterThan(0);
  expect(one.side).toBeGreaterThan(two.side);
  expect(one.side).toBeLessThan(0.5);
});

test('a long one is wider than the box, and the icon gives way to all of it', () => {
  for (const text of ['1.11.0', '100%', '10/12', '1.11.0-test.1']) {
    expect(figureShape(text).width, text).toBeGreaterThan(1);
    expect(figureShape(text).side, text).toBe(0);
  }
});

test('one that just fits leaves nothing of the icon beside it', () => {
  const { width, side } = figureShape('19%');
  expect(width).toBeLessThan(1);
  expect(side).toBe(0);
});

test('the number stays in the height of the box', () => {
  expect(FIGURE.baseline).toBeLessThanOrEqual(FIGURE.box);
  expect(FIGURE.top).toBeLessThan(FIGURE.baseline - FIGURE.fontSize * 0.7);
});

test('the share of the memory Axiboard and its sessions use', () => {
  const GB = 1024 ** 3;
  const measured = (data: object) => ramShare(unchecked<UsageData>(data));
  expect(measured({ totalMemBytes: 64 * GB, app: { rssBytes: 2 * GB }, owners: [{ kind: 'session', id: 'a', rssBytes: 10 * GB }] })).toBe('19%');
  expect(measured({ totalMemBytes: 64 * GB, axiboard: { rssBytes: GB, processCount: 3 }, owners: [] })).toBe('1.6%');
  expect(measured({ owners: [] })).toBe('');
  expect(ramShare(null)).toBe('');
});
