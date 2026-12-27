// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Which groups of sessions split in one page are folded in the sidebar: kept while the window lives, a reload included.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { foldSplit, splitFolded } from './split-folds';

beforeEach(() => {
  sessionStorage.clear();
});
afterEach(() => {
  vi.restoreAllMocks();
});

test('a group is open until it is folded, and each is folded on its own', () => {
  expect(splitFolded('L1')).toBe(false);
  foldSplit('L1', true);
  foldSplit('L2', true);
  foldSplit('L2', true);
  expect([splitFolded('L1'), splitFolded('L2'), splitFolded('L3')]).toEqual([true, true, false]);
  foldSplit('L2', false);
  expect([splitFolded('L1'), splitFolded('L2')]).toEqual([true, false]);
});

test('it is in the storage a reload keeps and a restart does not', () => {
  foldSplit('L1', true);
  expect([sessionStorage.getItem('projects.splitsFolded'), localStorage.getItem('projects.splitsFolded')]).toEqual(['["L1"]', null]);
});

test.each(['{nope', '{"L1":true}', 'null'])('a storage that holds %s folds nothing', (saved) => {
  sessionStorage.setItem('projects.splitsFolded', saved);
  expect(splitFolded('L1')).toBe(false);
  foldSplit('L1', true);
  expect(splitFolded('L1')).toBe(true);
});

test('a storage that refuses to be written leaves the groups open', () => {
  vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => {
    throw new Error('full');
  });
  foldSplit('L1', true);
  expect(splitFolded('L1')).toBe(false);
});
