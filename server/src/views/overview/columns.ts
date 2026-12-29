// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The panels in as many columns as the width takes, each in the shortest one so far, in the order of the layout.
import type { Panel } from './panel-model';

export const COLUMN_WIDTH = 46;

export const columnsFor = (width: number): number => Math.max(1, Math.min(4, Math.floor(width / COLUMN_WIDTH)));

/** The lines a panel takes: its entries with their details, and its frame. */
const heightOf = (panel: Panel): number => panel.entries.reduce((sum, entry) => sum + (entry.detail ? 2 : 1), 2);

interface Column {
  readonly panels: Panel[];
  height: number;
}

export function spread(panels: readonly Panel[], count: number): Panel[][] {
  const columns = Array.from({ length: count }, (): Column => ({ panels: [], height: 0 }));
  for (const panel of panels) {
    // The sort keeps the order of equals: the leftmost of the shortest.
    for (const shortest of columns.toSorted((a, b) => a.height - b.height).slice(0, 1)) {
      shortest.panels.push(panel);
      shortest.height += heightOf(panel);
    }
  }
  return columns.map((column) => column.panels);
}
