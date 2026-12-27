// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// When a session set aside comes back, on its row: the time, and the reason in the tooltip.
import { act, render } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { sessionsLater } from '../state/session-later';
import { LaterMark } from './LaterMark';

beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'] });
  vi.setSystemTime(new Date(2027, 0, 4, 12));
});
afterEach(() => {
  vi.useRealTimers();
  sessionsLater.set({ isOn: false, bySession: {} });
});

test('it shows from when the session is set aside to when it is back', () => {
  let id = 'other';
  const { container } = render(<LaterMark sessionId={() => id} />);
  expect(container.innerHTML).toBe('');
  id = 'a';
  const until = new Date(2027, 0, 5, 9).toISOString();
  act(() => {
    sessionsLater.set({ isOn: true, bySession: { a: { until, note: 'after the release' } } });
  });
  const mark = container.querySelector('.later-mark');
  expect(mark?.textContent).toMatch(/^tomorrow 9:00\sAM$/);
  expect(mark?.getAttribute('title')).toMatch(/^Set aside until tomorrow 9:00\sAM · after the release$/);
  expect(mark?.querySelector('svg')).not.toBeNull();
  act(() => {
    sessionsLater.set({ isOn: true, bySession: { a: { until, note: '' } } });
  });
  expect(mark?.getAttribute('title')).toMatch(/AM$/);
  act(() => {
    sessionsLater.set({ isOn: true, bySession: {} });
  });
  expect(container.innerHTML).toBe('');
});

test('a row gives the id itself', () => {
  sessionsLater.set({ isOn: true, bySession: { a: { until: new Date(2027, 0, 4, 18).toISOString(), note: '' } } });
  expect(render(<LaterMark sessionId="a" />).container.textContent).toMatch(/^6:00\sPM$/);
});
