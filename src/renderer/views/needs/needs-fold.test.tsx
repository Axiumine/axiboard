// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Whether "Needs you" is folded: kept for the next start, and a store that refuses changes nothing else.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { needsFolded, setNeedsFolded } from './needs-fold';

const atNextStart = async (): Promise<boolean> => {
  vi.resetModules();
  return (await import('./needs-fold')).needsFolded.get();
};

beforeEach(() => localStorage.clear());
afterEach(() => vi.restoreAllMocks());

test('it is open at first, and the next start finds it as it was left', async () => {
  expect(needsFolded.get()).toBe(false);
  setNeedsFolded(true);
  expect(needsFolded.get()).toBe(true);
  expect(await atNextStart()).toBe(true);
  setNeedsFolded(false);
  expect(await atNextStart()).toBe(false);
});

test('a store that refuses leaves it open at the start, and the choice holds in the window', async () => {
  vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => {
    throw new Error('refused');
  });
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('refused');
  });
  expect(await atNextStart()).toBe(false);
  setNeedsFolded(true);
  expect(needsFolded.get()).toBe(true);
});
