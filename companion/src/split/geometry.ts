// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where a split's panes and dividers go in an area, from the tree shared with the desktop (tile-layout).
import { tileRects } from '@axiboard/shared/tile-layout';
import type { TileNode, TileRect } from '@axiboard/shared/tile-layout-types';

/** The space between two panes, the divider's line in the middle of it. */
export const GAP = 6;

export type PaneDivider = {
  /** The steps from the root to the split: what setTileRatio takes. */
  path: ('a' | 'b')[];
  /** Panes side by side: the line is upright and dragged sideways. */
  isRow: boolean;
  ratio: number;
  /** The area the split divides: a drag is a share of it. */
  area: TileRect;
  /** Where the line is, GAP wide. */
  line: TileRect;
};

const childAreas = (node: Extract<TileNode, { split: unknown }>, area: TileRect): [TileRect, TileRect] => {
  if (node.split === 'row') {
    const width = area.width * node.ratio;
    return [
      { ...area, width },
      { ...area, x: area.x + width, width: area.width - width },
    ];
  }
  const height = area.height * node.ratio;
  return [
    { ...area, height },
    { ...area, y: area.y + height, height: area.height - height },
  ];
};

export function dividersOf(node: TileNode, area: TileRect, path: ('a' | 'b')[] = []): PaneDivider[] {
  if (!('split' in node)) return [];
  const [a, b] = childAreas(node, area);
  const isRow = node.split === 'row';
  const line = isRow ? { x: b.x - GAP / 2, y: area.y, width: GAP, height: area.height } : { x: area.x, y: b.y - GAP / 2, width: area.width, height: GAP };
  return [{ path, isRow, ratio: node.ratio, area, line }, ...dividersOf(node.a, a, [...path, 'a']), ...dividersOf(node.b, b, [...path, 'b'])];
}

/** Each pane's place, keyed by session, with half a gap off every side that has a neighbour. */
export function paneRects(tree: TileNode, area: TileRect): Map<string, TileRect> {
  const rects = tileRects(tree, area);
  const half = GAP / 2;
  for (const [id, rect] of rects) {
    const left = rect.x > area.x + 0.5 ? half : 0;
    const top = rect.y > area.y + 0.5 ? half : 0;
    const right = rect.x + rect.width < area.x + area.width - 0.5 ? half : 0;
    const bottom = rect.y + rect.height < area.y + area.height - 0.5 ? half : 0;
    rects.set(id, { x: rect.x + left, y: rect.y + top, width: rect.width - left - right, height: rect.height - top - bottom });
  }
  return rects;
}
