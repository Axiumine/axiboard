// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The links between sessions as the page keeps them: read at once and at each change, kept when a read fails.
import { beforeEach, describe, expect, test, vi } from 'vitest';
import { followHandoffs, handoffs } from './handoffs';
import { partly } from '../../../testing/stand-in';

const link = { next: { from: ['old'], title: 'Fix parser' } };
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  handoffs.set({});
});

describe('the links of the sessions that continue another', () => {
  test('they are read at once and again at each change, and the list is drawn again each time', async () => {
    let changed = (): void => {};
    const getHandoffs = vi.fn().mockResolvedValueOnce(link).mockResolvedValueOnce({});
    window.api = partly<typeof window.api>({
      getHandoffs,
      onHandoffsChanged: (callback: () => void) => {
        changed = callback;
        return () => {};
      },
    });
    const redraw = vi.fn();
    followHandoffs(redraw);
    await settle();
    expect(handoffs.get()).toEqual(link);
    expect(redraw).toHaveBeenCalledTimes(1);
    changed();
    await settle();
    expect(handoffs.get()).toEqual({});
    expect(redraw).toHaveBeenCalledTimes(2);
  });

  test.each([
    ['main answers with an error', vi.fn().mockResolvedValue({ error: 'no database' })],
    ['the request fails', vi.fn().mockRejectedValue(new Error('closed'))],
  ])('when %s, the links there were stay', async (_case, getHandoffs) => {
    handoffs.set(link);
    window.api = partly<typeof window.api>({ getHandoffs, onHandoffsChanged: () => () => {} });
    const redraw = vi.fn();
    followHandoffs(redraw);
    await settle();
    expect(handoffs.get()).toEqual(link);
    expect(redraw).not.toHaveBeenCalled();
  });
});
