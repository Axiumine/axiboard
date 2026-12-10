// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The island of views/stats/StatsView.tsx as one component that publishes loadStats on window, and the harnesses of the
// golden tests, which used to live there (testing/page-names/README.md).
import * as React from 'react';
import { StatsBody, StatsWindow, resetStatsCache } from '../../../../src/renderer/views/stats/StatsView';

/**
 * The island in index.html's #stats-viewer-body. It publishes loadStats on
 * window, which app.js calls when the Stats tab shows (the tests' page).
 */
export function StatsIsland(): React.ReactElement {
  const onReady = React.useCallback((load: () => Promise<void>) => {
    (window as unknown as { loadStats?: () => Promise<void> }).loadStats = load;
  }, []);
  React.useEffect(() => () => { delete (window as unknown as { loadStats?: unknown }).loadStats; }, []);
  return <StatsBody onReady={onReady} />;
}

/** The harness of the golden tests: StatsIsland in index.html, with the helpers the page loads before it. */
export async function renderStatsIsland<V>(golden: {
  loadLegacy: (opts: object) => Promise<object>;
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
}, opts: object): Promise<V> {
  resetStatsCache();
  const env = await golden.loadLegacy(opts);
  return golden.renderReact(<StatsIsland />, { env, container: '#stats-viewer-body' });
}

/** The harness of the golden tests: StatsWindow in stats.html's markup. */
export async function renderStatsWindow<V>(golden: {
  renderReact: (element: React.ReactElement, opts: object) => Promise<V>;
  legacyPageHtml: (page: string) => string;
}, opts: object): Promise<V> {
  resetStatsCache();
  return golden.renderReact(<StatsWindow />, { ...opts, html: golden.legacyPageHtml('stats'), container: '#stats-viewer-body' });
}
