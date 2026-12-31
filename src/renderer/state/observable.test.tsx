// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { describe, expect, test, vi } from 'vitest';
import { ObservableMap, ObservableValue, Signals } from './observable';

describe('ObservableMap', () => {
  test('is a Map: same contents, iteration and size as a plain Map after the same calls', () => {
    const plain = new Map<string, number>();
    const seen = new ObservableMap<string, number>();
    for (const m of [plain, seen]) {
      m.set('a', 1).set('b', 2);
      m.set('a', 3);
      m.delete('b');
      m.delete('missing');
      m.set('c', 4);
    }
    expect([...seen]).toEqual([...plain]);
    expect(seen.size).toBe(plain.size);
    expect(seen).toBeInstanceOf(Map);
    expect(new ObservableMap([['x', 1]]).get('x')).toBe(1);
  });

  test('tells subscribers of every change, and only of changes', () => {
    const map = new ObservableMap<string, number>();
    const listener = vi.fn();
    const off = map.subscribe(listener);
    // 'a' is set again on purpose: writing over a key is a change too.
    map.set('a', 1).set('a', 2);
    map.delete('missing');
    map.delete('a');
    map.clear();
    expect(listener).toHaveBeenCalledTimes(3);
    expect(map.getVersion()).toBe(3);
    map.set('b', 1);
    map.clear();
    expect(listener).toHaveBeenCalledTimes(5);
    map.touch();
    expect(listener).toHaveBeenCalledTimes(6);
    off();
    map.set('c', 1);
    expect(listener).toHaveBeenCalledTimes(6);
  });
});

describe('ObservableValue and Signals', () => {
  test('a value notifies when it changes, not when set to the same', () => {
    const value = new ObservableValue<string | null>(null);
    const listener = vi.fn();
    value.subscribe(listener);
    value.set(null);
    value.set('a');
    value.set('a');
    value.set('b');
    expect(value.get()).toBe('b');
    expect(listener).toHaveBeenCalledTimes(2);
    expect(value.getVersion()).toBe(2);
  });

  test('signals by name', () => {
    const signals = new Signals();
    const a = vi.fn();
    const b = vi.fn();
    signals.observe('a').subscribe(a);
    const offB = signals.observe('b').subscribe(b);
    signals.notify('a');
    signals.notify('a');
    signals.notify('b');
    offB();
    signals.notify('b');
    expect(a).toHaveBeenCalledTimes(2);
    expect(b).toHaveBeenCalledTimes(1);
    expect(signals.observe('a').getVersion()).toBe(2);
  });
});
