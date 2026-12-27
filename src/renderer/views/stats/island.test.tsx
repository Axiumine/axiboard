// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view's islands: loadStats for the main window's tab, and the window of its own.
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';

const api = {
  refreshStats: vi.fn(() => Promise.resolve({ stats: null, usage: {}, statsError: 'No CLI.' })),
  getStats: vi.fn(() => Promise.resolve(null)),
  getUsage: vi.fn(() => Promise.resolve({})),
};

/** A fresh copy of the module: what loadStats runs is state of the module. */
let island: typeof import('./island');

beforeEach(async () => {
  vi.clearAllMocks();
  Object.assign(window, { api });
  vi.resetModules();
  island = await import('./island');
});

afterEach(() => {
  document.body.innerHTML = '';
});

describe('the main window', () => {
  test('loadStats is a promise that settles at once before the body is drawn', async () => {
    await expect(island.loadStats()).resolves.toBeUndefined();
    expect(api.refreshStats).not.toHaveBeenCalled();
  });

  test('a page without the body has nothing to install', async () => {
    island.installStatsIsland();
    await island.loadStats();
    expect(api.refreshStats).not.toHaveBeenCalled();
  });

  test('the body is drawn, and loadStats then loads it', async () => {
    document.body.innerHTML = '<div id="stats-viewer-body"></div>';
    island.installStatsIsland();
    await island.loadStats();
    expect(api.refreshStats).toHaveBeenCalledOnce();
    await vi.waitFor(() => {
      expect(document.querySelector('.stats-refresh-error')?.textContent).toBe('Stats refresh failed. No CLI.');
    });
  });
});

describe('the window of its own', () => {
  test('it draws and loads at once', async () => {
    document.body.innerHTML = '<div id="stats-viewer-body"></div>';
    island.installStatsWindow();
    await vi.waitFor(() => {
      expect(api.refreshStats).toHaveBeenCalledOnce();
    });
  });

  test('a page without the body has nothing to install', () => {
    island.installStatsWindow();
    expect(api.refreshStats).not.toHaveBeenCalled();
  });
});
