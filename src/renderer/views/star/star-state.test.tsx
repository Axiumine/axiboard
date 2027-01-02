// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When the box that asks for a star is due: after an hour of use, not within a month of its X, never once settled.
import { expect, test } from 'vitest';
import { addUsage, putAway, settle, starBoxDue, starState } from '../../../../shared/src/star-prompt';

const MINUTE = 60_000;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const NOW = Date.UTC(2026, 11, 1);
const used = (ms: number) => starState({ usageMs: ms });

test('a saved state that is missing or broken starts over', () => {
  const fresh = { usageMs: 0, hiddenUntil: 0, settled: false };
  expect(starState(null)).toEqual(fresh);
  expect(starState('nonsense')).toEqual(fresh);
  expect(starState({ usageMs: -1, hiddenUntil: 'soon', settled: 'yes' })).toEqual(fresh);
  expect(starState({ usageMs: Infinity, hiddenUntil: Number.NaN })).toEqual(fresh);
  expect(starState({ usageMs: 5, hiddenUntil: 9, settled: true })).toEqual({ usageMs: 5, hiddenUntil: 9, settled: true });
});

test('due after an hour of use, not before', () => {
  expect(starBoxDue(used(HOUR - 1), NOW)).toBe(false);
  expect(starBoxDue(used(HOUR), NOW)).toBe(true);
});

test('a step of use adds two minutes at most: a longer one is a computer that slept', () => {
  expect(addUsage(used(0), MINUTE).usageMs).toBe(MINUTE);
  expect(addUsage(used(MINUTE), 3 * HOUR).usageMs).toBe(3 * MINUTE);
  expect(addUsage(used(MINUTE), -5).usageMs).toBe(MINUTE);
});

test('put away, it is back after 30 days', () => {
  const away = putAway(used(HOUR), NOW);
  expect(away).toEqual({ usageMs: HOUR, hiddenUntil: NOW + 30 * DAY, settled: false });
  expect(starBoxDue(away, NOW)).toBe(false);
  expect(starBoxDue(away, NOW + 30 * DAY - 1)).toBe(false);
  expect(starBoxDue(away, NOW + 30 * DAY)).toBe(true);
});

test('a clock set back does not keep it away for longer than a month', () => {
  expect(starBoxDue(putAway(used(HOUR), NOW + 400 * DAY), NOW)).toBe(true);
});

test('settled, it never comes back', () => {
  const settled = settle(used(HOUR));
  expect(settled).toEqual({ usageMs: HOUR, hiddenUntil: 0, settled: true });
  expect(starBoxDue(addUsage(settled, MINUTE), NOW + 400 * DAY)).toBe(false);
});
