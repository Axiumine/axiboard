// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';

import { leaveFit, takeFit } from '../fit-turn';

beforeEach(() => {
  jest.useFakeTimers();
});
afterEach(() => {
  jest.useRealTimers();
});

describe('a switch left by a terminal that goes', () => {
  it('is taken once, by a view of the same session', () => {
    leaveFit('a');
    expect(takeFit('b')).toBe(false);
    expect(takeFit('a')).toBe(true);
    expect(takeFit('a')).toBe(false);
  });

  it('is gone when the session was left: nobody took it in time', () => {
    leaveFit('a');
    jest.advanceTimersByTime(1000);
    expect(takeFit('a')).toBe(false);
  });

  it('waits from the last time it was left', () => {
    leaveFit('a');
    jest.advanceTimersByTime(600);
    leaveFit('a');
    jest.advanceTimersByTime(600);
    expect(takeFit('a')).toBe(true);
  });
});
