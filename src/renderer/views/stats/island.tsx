// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Stats view's islands: in index.html the body of #stats-viewer and loadStats, which the shell calls when the Stats
// tab shows (imported by it; its name on a test page is testing/page-names/views/stats/island.ts); in stats.html the
// whole window (StatsWindow).
import { mountIsland } from '../../app/mount';
import { StatsBody, StatsWindow } from './StatsView';

let load: (() => Promise<void>) | null = null;

/** What the Stats tab runs when it shows (the old loadStats page global): the body's load, or nothing before it is drawn. */
export function loadStats(): Promise<void> {
  return load ? load() : Promise.resolve();
}

/** index.html: StatsBody in #stats-viewer-body, and loadStats() as before. */
export function installStatsIsland(): void {
  const body = document.getElementById('stats-viewer-body');
  if (!body) return;
  mountIsland(
    body,
    <StatsBody
      onReady={(fn) => {
        load = fn;
      }}
    />,
    { sync: true },
  );
}

/** stats.html: the window, its first load and its refresh button. */
export function installStatsWindow(): void {
  const body = document.getElementById('stats-viewer-body');
  if (body) mountIsland(body, <StatsWindow />);
}
