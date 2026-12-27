// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the user asked to see in a view that was not open yet (wanted.ts): by project and folder, for a minute.
// Run: npx vitest run src/renderer/views/git-workspace/wanted.test.tsx
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { WANTED_MS, Wanted } from './wanted';

beforeEach(() => {
  vi.useFakeTimers({ now: Date.UTC(2026, 0, 1) });
});
afterEach(() => {
  vi.useRealTimers();
});

test('it is of one folder of one project, the last one asked for, until it is taken or dropped', () => {
  const wanted = new Wanted<number>();
  expect(wanted.of('p1', '/a')).toBeNull();
  wanted.want('p1', '/a', 1);
  wanted.want('p1', '/a', 2);
  wanted.want('p1', '/b', 3);
  expect([wanted.of('p1', '/a'), wanted.of('p1', '/a'), wanted.of('p1', '/b'), wanted.of('p2', '/a')]).toEqual([2, 2, 3, null]);
  expect([wanted.take('p1', '/a'), wanted.take('p1', '/a')]).toEqual([2, null]);
  wanted.drop('p1', '/b');
  expect(wanted.of('p1', '/b')).toBeNull();
});

test('one that no view took in a minute is forgotten: the user has moved on', () => {
  const wanted = new Wanted<number>();
  wanted.want('p1', '', 1);
  vi.advanceTimersByTime(WANTED_MS - 1);
  expect(wanted.of('p1', '')).toBe(1);
  vi.advanceTimersByTime(1);
  expect(wanted.of('p1', '')).toBeNull();
  expect(wanted.take('p1', '')).toBeNull();
  expect(WANTED_MS).toBe(60_000);
});
