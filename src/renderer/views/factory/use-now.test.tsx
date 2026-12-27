// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act, renderHook } from '@testing-library/react';
import { afterEach, expect, test, vi } from 'vitest';
import { useNow } from './use-now';

afterEach(() => vi.useRealTimers());

test('reads the time at once, again at every interval, and stops when the component goes', () => {
  vi.useFakeTimers();
  vi.setSystemTime(1000);
  const { result, unmount } = renderHook(() => useNow(500));
  expect(result.current).toBe(1000);
  act(() => {
    vi.advanceTimersByTime(500);
  });
  expect(result.current).toBe(1500);
  unmount();
  expect(vi.getTimerCount()).toBe(0);
});
