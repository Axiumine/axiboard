// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main page's entry installs each part on its own: one that throws is reported by its name and the parts after it are
// installed all the same (the dev bridge is the last one).
import { afterAll, describe, expect, test, vi } from 'vitest';
import { byName } from '../../../testing/must';

vi.mock('../views/stats/island', () => ({
  installStatsIsland: () => {
    throw new Error('stats failed');
  },
}));

const w = byName(window);

describe('islands-index entry: a part that fails', () => {
  afterAll(() => {
    delete w.__ax;
    document.body.innerHTML = '';
  });

  test('is reported under its name, and the parts after it still install', { timeout: 120_000 }, async () => {
    const consoleError = vi.spyOn(console, 'error').mockImplementation(() => {});
    document.body.innerHTML = '<div id="app-container"></div>';
    await import('./index');
    expect(consoleError).toHaveBeenCalledWith('[page] step (installStatsIsland)', expect.objectContaining({ message: 'stats failed' }));
    expect(window.__ax?.dev).toBeDefined();
    consoleError.mockRestore();
  });
});
