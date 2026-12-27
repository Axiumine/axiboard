// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's button for all the sessions on screen: each in a window of its own, many only once asked about.
import { afterEach, expect, test, vi } from 'vitest';
import { popOutAll } from './overview-header';

const h = vi.hoisted(() => ({ confirm: vi.fn(() => true) }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...(await original<typeof import('../../ui/overlay-target')>()), confirmOnTarget: h.confirm }));

const popOut = vi.fn<(id: string) => void>();
const SEVEN = ['1', '2', '3', '4', '5', '6', '7'];

afterEach(() => {
  vi.clearAllMocks();
});

test('a few open at once', () => {
  popOutAll(['a', 'b'], popOut);
  expect(h.confirm).not.toHaveBeenCalled();
  expect(popOut.mock.calls).toEqual([['a'], ['b']]);
});

test('many are asked about first', () => {
  h.confirm.mockReturnValueOnce(false);
  popOutAll(SEVEN, popOut);
  expect(h.confirm).toHaveBeenCalledWith('Open 7 sessions, each in a window of its own?');
  expect(popOut).not.toHaveBeenCalled();
  popOutAll(SEVEN, popOut);
  expect(popOut).toHaveBeenCalledTimes(7);
});
