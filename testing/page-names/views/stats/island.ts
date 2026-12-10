// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page global of views/stats/island.tsx: loadStats, which app.js called when the Stats tab shows, for the tests that
// drive a page by it (testing/page-names/README.md).
import { loadStats } from '../../../../src/renderer/views/stats/island';

export function installStatsIsland(target: Record<string, unknown> = window as unknown as Record<string, unknown>): void {
  if (!document.getElementById('stats-viewer-body')) return;
  target.loadStats = loadStats;
}
