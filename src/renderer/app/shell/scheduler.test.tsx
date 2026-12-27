// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The shell's polling chain (R22b): same timers, same periods, in the order they start.
import { afterEach, describe, expect, it, vi } from 'vitest';
import { every, pollChain, rearm } from './scheduler';

afterEach(() => {
  vi.useRealTimers();
});

describe('the polling chain', () => {
  it('runs every period, re-arms a one-shot timer, and lists the chain in its starting order', () => {
    vi.useFakeTimers();
    const ran: string[] = [];
    const stop = every('a-repeating', 100, () => ran.push('every'));
    rearm('a-one-shot', 50, () => ran.push('first'));
    rearm('a-one-shot', 80, () => ran.push('second'));
    vi.advanceTimersByTime(79);
    expect(ran).toEqual([]);
    vi.advanceTimersByTime(1);
    expect(ran).toEqual(['second']);
    vi.advanceTimersByTime(20);
    expect(ran).toEqual(['second', 'every']);
    vi.advanceTimersByTime(100);
    expect(ran).toEqual(['second', 'every', 'every']);
    stop();
    vi.advanceTimersByTime(500);
    expect(ran).toEqual(['second', 'every', 'every']);
    expect(pollChain().filter((entry) => entry.name.startsWith('a-'))).toEqual([
      { name: 'a-repeating', periodMs: 100 },
      { name: 'a-one-shot', periodMs: 80 },
    ]);
  });
});
