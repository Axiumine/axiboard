// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview's button for all the sessions on screen: each in a window of its own, many only once asked about.
import { afterEach, expect, test, vi } from 'vitest';
import { popOutAll } from './overview-header';

const h = vi.hoisted(() => ({ popOutSession: vi.fn(), confirm: vi.fn(() => true) }));
vi.mock('../session-window/host', () => ({ popOutSession: h.popOutSession }));
vi.mock('../../ui/overlay-target', async (original) => ({ ...await original<typeof import('../../ui/overlay-target')>(), confirmOnTarget: h.confirm }));

const SEVEN = ['1', '2', '3', '4', '5', '6', '7'];

afterEach(() => { vi.clearAllMocks(); });

test('a few open at once', () => {
  popOutAll(['a', 'b']);
  expect(h.confirm).not.toHaveBeenCalled();
  expect(h.popOutSession.mock.calls).toEqual([['a'], ['b']]);
});

test('many are asked about first', () => {
  h.confirm.mockReturnValueOnce(false);
  popOutAll(SEVEN);
  expect(h.confirm).toHaveBeenCalledWith('Open 7 sessions, each in a window of its own?');
  expect(h.popOutSession).not.toHaveBeenCalled();
  popOutAll(SEVEN);
  expect(h.popOutSession).toHaveBeenCalledTimes(7);
});
