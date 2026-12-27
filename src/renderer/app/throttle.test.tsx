// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// throttled: a call after a quiet time runs at once, and the calls in the wait are one more run at its end.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { throttled } from './throttle';

beforeEach(() => {
  vi.useFakeTimers();
});
afterEach(() => {
  vi.useRealTimers();
});

describe('throttled', () => {
  test('the first call runs at once, and a burst after it is one run when the time is over', () => {
    const run = vi.fn();
    const call = throttled(run, 100);
    call();
    expect(run).toHaveBeenCalledTimes(1);
    call();
    call();
    call();
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(99);
    expect(run).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(1000);
    expect(run).toHaveBeenCalledTimes(2);
  });

  test('a call after a quiet time runs at once again, and the time counts from the last run, not from the last call', () => {
    const run = vi.fn();
    const call = throttled(run, 100);
    call();
    vi.advanceTimersByTime(60);
    call();
    vi.advanceTimersByTime(40);
    expect(run).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(500);
    call();
    expect(run).toHaveBeenCalledTimes(3);
  });
});

describe('throttled and the system clock', () => {
  test('a clock that steps back is not a long wait: the time is measured by the monotonic clock', () => {
    const run = vi.fn();
    const call = throttled(run, 100);
    call();
    vi.advanceTimersByTime(1000);
    // The user sets the clock back an hour (or a time sync does): 1000 ms have passed all the same.
    vi.setSystemTime(Date.now() - 3_600_000);
    call();
    expect(run).toHaveBeenCalledTimes(2);
    call();
    vi.advanceTimersByTime(100);
    expect(run).toHaveBeenCalledTimes(3);
  });
});
