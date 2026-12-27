// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { act } from 'react';
import { AppState } from 'react-native';
import { afterEach, beforeEach, describe, expect, it, jest } from '@jest/globals';
import { createRoot } from 'test-renderer';

import { PICKING_LIMIT_MS, useAppActive, whilePicking } from '../app-active';

const mockListeners = new Set<() => void>();
jest.mock('@/store/connection', () => ({
  onDesktopEvent: (listener: () => void) => {
    mockListeners.add(listener);
    return () => mockListeners.delete(listener);
  },
}));

let change: (state: string) => void = () => {};
let active: boolean;
const keep = (value: boolean) => {
  active = value;
};
function Probe({ on }: { on: (value: boolean) => void }) {
  on(useAppActive());
  return null;
}

const goes = (state: string) =>
  act(async () => {
    change(state);
  });
const passes = (ms: number) =>
  act(async () => {
    await jest.advanceTimersByTimeAsync(ms);
  });

let renderer: ReturnType<typeof createRoot>;
beforeEach(async () => {
  jest.useFakeTimers();
  jest.spyOn(AppState, 'addEventListener').mockImplementation((_type, listener) => {
    change = listener as (state: string) => void;
    return { remove: () => {} } as never;
  });
  renderer = createRoot();
  await act(async () => {
    renderer.render(<Probe on={keep} />);
  });
});
afterEach(async () => {
  await passes(PICKING_LIMIT_MS);
  await act(async () => {
    renderer.unmount();
  });
  jest.useRealTimers();
  jest.restoreAllMocks();
});

/** A picker that is open until `close`. */
function open() {
  let close: (value: string) => void = () => {};
  let picked!: Promise<string>;
  return {
    async start() {
      await act(async () => {
        picked = whilePicking(
          () =>
            new Promise<string>((resolve) => {
              close = resolve;
            }),
        );
      });
    },
    async close() {
      await act(async () => {
        close('photo');
      });
      return picked;
    },
  };
}

describe('the app in front, for a terminal', () => {
  it('is not while the app is in the background', async () => {
    await goes('background');
    expect(active).toBe(false);
    await goes('active');
    expect(active).toBe(true);
  });

  it('stays so while a system picker is over the app, and until the app is back', async () => {
    const picker = open();
    await picker.start();
    await goes('background');
    expect(active).toBe(true);
    // Android answers a moment before it says the app is in front again.
    await expect(picker.close()).resolves.toBe('photo');
    expect(active).toBe(true);
    await goes('active');
    await passes(5000);
    expect(active).toBe(true);
    await goes('background');
    expect(active).toBe(false);
    expect(mockListeners.size).toBe(0);
  });

  it('lets go after two minutes of a picker left open', async () => {
    const picker = open();
    await picker.start();
    await goes('background');
    await passes(PICKING_LIMIT_MS - 1);
    expect(active).toBe(true);
    await passes(1);
    expect(active).toBe(false);
    await picker.close();
  });

  it('counts the two minutes by what the computer sends too, as Android stops the timers in the background', async () => {
    const picker = open();
    await picker.start();
    await goes('background');
    const later = Date.now() + PICKING_LIMIT_MS;
    await act(async () => {
      for (const listener of mockListeners) listener();
    });
    expect(active).toBe(true);
    jest.setSystemTime(later);
    await act(async () => {
      for (const listener of mockListeners) listener();
    });
    expect(active).toBe(false);
    await picker.close();
  });

  it('leaves a second picker its own time when the first is done with', async () => {
    const first = open();
    await first.start();
    await first.close();
    const second = open();
    await second.start();
    await goes('background');
    await passes(5000);
    expect(active).toBe(true);
    await second.close();
    await passes(5000);
    expect(active).toBe(false);
  });
});
