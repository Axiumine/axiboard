// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// cells.ts — where each card goes in the shape the area has room for, in reading order: that is the order of Tab and of
// a screen reader too. Each app turns a place into its own style.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { inTwoColumns, readingOrder, type OverviewShape } from './phone-layout';
import type { Placed } from './types';

type CellPlace =
  | { shape: 'grid'; x: number; y: number; w: number }
  /** `wide`: the whole row. */
  | { shape: 'two'; wide: boolean }
  | { shape: 'one' };

interface WidgetCell {
  id: string;
  /** Its height in rows; the most it can take, where it `grows` with its content. */
  h: number;
  grows: boolean;
  place: CellPlace;
}

function cellsOf(items: readonly Placed[], shape: OverviewShape): WidgetCell[] {
  if (shape === 'two') return inTwoColumns(items).map(({ id, wide, h }) => ({ id, h, grows: false, place: { shape, wide } }));
  return readingOrder(items).map(({ id, x, y, w, h }) => ({ id, h, grows: shape === 'one', place: shape === 'one' ? { shape } : { shape, x, y, w } }));
}

export type { CellPlace, WidgetCell };
export { cellsOf };
