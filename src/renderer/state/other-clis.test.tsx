// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The CLIs the user added, as the page keeps them for its menus: read at the start and at each change.
import { afterEach, expect, test, vi } from 'vitest';
import type { SavedCli } from '../../common/other-clis';
import { followOtherClis, otherClis } from './other-clis';

const MINE: SavedCli = { id: 'mine', name: 'Mine', command: 'mine' };
const settle = () => new Promise((resolve) => setTimeout(resolve, 0));

afterEach(() => {
  otherClis.set([]);
  Reflect.deleteProperty(window, 'api');
});

test('the list is read, and read again when it changes; a read that fails keeps the one there is', async () => {
  const heard: (() => void)[] = [];
  const getOtherClis = vi.fn<() => Promise<SavedCli[]>>().mockResolvedValueOnce([MINE]).mockRejectedValueOnce(new Error('closing')).mockResolvedValueOnce([]);
  Reflect.set(window, 'api', { getOtherClis, onOtherClisChanged: (callback: () => void) => heard.push(callback) });
  expect(otherClis.get()).toEqual([]);
  followOtherClis();
  await settle();
  expect(otherClis.get()).toEqual([MINE]);
  heard.at(0)?.();
  await settle();
  expect(otherClis.get()).toEqual([MINE]);
  heard.at(0)?.();
  await settle();
  expect(otherClis.get()).toEqual([]);
});
