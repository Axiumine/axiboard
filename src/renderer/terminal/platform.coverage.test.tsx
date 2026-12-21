// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page's platform: macOS from window.api, read once by isMac().
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

/** The test's window, kept: some tests stub the global away. */
const win: object = window;


beforeEach(() => {
  vi.resetModules();
});
afterEach(() => {
  Reflect.deleteProperty(win, 'api');
});

describe('platformIsMac', () => {
  test('is true for darwin only', async () => {
    const { platformIsMac } = await import('./platform');
    Reflect.set(win, 'api', { platform: 'darwin' });
    expect(platformIsMac()).toBe(true);
    Reflect.set(win, 'api', { platform: 'linux' });
    expect(platformIsMac()).toBe(false);
    Reflect.set(win, 'api', {});
    expect(platformIsMac()).toBe(false);
  });

  test('is false on a page without the preload', async () => {
    const { platformIsMac } = await import('./platform');
    Reflect.deleteProperty(win, 'api');
    expect(platformIsMac()).toBe(false);
  });

  test('is false without a window', async () => {
    const { platformIsMac } = await import('./platform');
    vi.stubGlobal('window', undefined);
    try {
      expect(platformIsMac()).toBe(false);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});

describe('isMac', () => {
  test('keeps the first answer for the life of the page', async () => {
    const { isMac } = await import('./platform');
    Reflect.set(win, 'api', { platform: 'darwin' });
    expect(isMac()).toBe(true);
    Reflect.set(win, 'api', { platform: 'linux' });
    expect(isMac()).toBe(true);
  });

  test('keeps a first answer of not macOS too', async () => {
    const { isMac } = await import('./platform');
    Reflect.set(win, 'api', { platform: 'win32' });
    expect(isMac()).toBe(false);
    Reflect.set(win, 'api', { platform: 'darwin' });
    expect(isMac()).toBe(false);
  });
});
