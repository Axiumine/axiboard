// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The events of a fake window.api that the chat tests share: its `on…` functions keep the listeners they are given,
// and a test calls them with `emit`.
import { act } from '@testing-library/react';
import { vi } from 'vitest';

type Listener = (...args: unknown[]) => void;

/** A set of listeners by event name: `on(name)` is an `on…` function of the fake api, `emit` calls what listens. */
export function chatEventHub() {
  const listeners = new Set<{ name: string; callback: Listener }>();
  return {
    /** Forgets every listener (for a test's beforeEach). */
    reset: (): void => {
      listeners.clear();
    },
    on: (name: string) =>
      vi.fn((callback: Listener) => {
        const entry = { name, callback };
        listeners.add(entry);
        return () => {
          listeners.delete(entry);
        };
      }),
    emit: (name: string, ...args: unknown[]) =>
      act(() => {
        for (const entry of [...listeners]) if (entry.name === name) entry.callback(...args);
      }),
  };
}
