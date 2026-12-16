// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// window.api as the Git Graph's views read it (page-api.ts): the page's own, none in a page with no preload, and none where there is no window.
import { afterEach, expect, test, vi } from 'vitest';
import { pageApi } from './page-api';

afterEach(() => {
  vi.unstubAllGlobals();
  delete (window as unknown as { api?: unknown }).api;
});

test('the page\'s own api, read each time it is asked for', () => {
  expect(pageApi()).toBeUndefined();
  const api = { gitGraph: () => 1 };
  (window as unknown as { api: unknown }).api = api;
  expect(pageApi()).toBe(api);
});

test('no api where there is no window', () => {
  vi.stubGlobal('window', undefined);
  expect(pageApi()).toBeUndefined();
});
