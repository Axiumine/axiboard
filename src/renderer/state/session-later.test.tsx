// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sessions set aside, as the page keeps them: read at once and at each change, kept when a read fails, the first to come back first.
import { beforeEach, expect, test, vi } from 'vitest';
import { partly } from '../../../testing/stand-in';
import { followSessionsLater, isSetAside, laterOf, sessionsLater, setAsideIn } from './session-later';

const until = (hour: number) => ({ until: `2027-01-04T${String(hour).padStart(2, '0')}:00:00.000Z`, note: '' });
const settle = () => new Promise((resolve) => setTimeout(resolve));

beforeEach(() => {
  sessionsLater.set({ isOn: true, bySession: {} });
});

test('they are read at once and at each change, and the list is drawn again', async () => {
  let changed = (): void => {};
  const getSessionsLater = vi
    .fn()
    .mockResolvedValueOnce({ isOn: true, bySession: { a: until(9) } })
    .mockResolvedValueOnce({ isOn: true, bySession: {} });
  window.api = partly<typeof window.api>({
    getSessionsLater,
    onSessionsLaterChanged: (callback: () => void) => {
      changed = callback;
      return () => {};
    },
  });
  let redrawn = 0;
  followSessionsLater(() => {
    redrawn += 1;
  });
  await settle();
  expect([laterOf('a'), laterOf('b'), redrawn]).toEqual([until(9), undefined, 1]);
  changed();
  await settle();
  expect([isSetAside({ sessionId: 'a' }), redrawn]).toEqual([false, 2]);
});

test('when the request fails, those there were stay', async () => {
  sessionsLater.set({ isOn: true, bySession: { a: until(9) } });
  window.api = partly<typeof window.api>({ getSessionsLater: vi.fn().mockRejectedValue(new Error('closed')), onSessionsLaterChanged: () => () => {} });
  const redraw = vi.fn();
  followSessionsLater(redraw);
  await settle();
  expect(isSetAside({ sessionId: 'a' })).toBe(true);
  expect(redraw).not.toHaveBeenCalled();
});

test('those of a list are given in the order they come back', () => {
  sessionsLater.set({ isOn: true, bySession: { a: until(12), b: until(9), c: until(10) } });
  expect(setAsideIn(['x', 'a', 'b', 'y', 'c'].map((sessionId) => ({ sessionId }))).map((s) => s.sessionId)).toEqual(['b', 'c', 'a']);
});
