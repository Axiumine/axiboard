// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderView, with every screen destroyed after its test: a test that fails before its own destroy() must not leave the
// intervals of a view behind, which would keep the run from ever ending.
import { afterEach } from 'node:test';
import { renderView as render } from '../../support/render-view';

const shown = new Set<Awaited<ReturnType<typeof render>>>();

export async function renderView(...args: Parameters<typeof render>): ReturnType<typeof render> {
  const screen = await render(...args);
  shown.add(screen);
  return screen;
}

afterEach(async () => {
  for (const screen of shown) await screen.destroy();
  shown.clear();
});
