// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each card goes in the shape the area has room for, in reading order: that is the order of Tab too.
import type { CSSProperties } from 'react';
import { inTwoColumns, readingOrder, type OverviewShape } from '../../../../shared/src/overview/phone-layout';
import type { Placed } from '../../../../shared/src/overview/types';

export interface Cell {
  id: string;
  /** Its height in rows; the most it can take, where it `grows` with its content. */
  h: number;
  grows: boolean;
  style: CSSProperties;
}

const inGrid = ({ id, x, y, w, h }: Placed): Cell =>
  ({ id, h, grows: false, style: { gridColumn: `${x + 1} / span ${w}`, gridRow: `${y + 1} / span ${h}` } });

export function cellsOf(items: readonly Placed[], shape: OverviewShape): Cell[] {
  if (shape === 'grid') return readingOrder(items).map(inGrid);
  if (shape === 'one') return readingOrder(items).map(({ id, h }) => ({ id, h, grows: true, style: {} }));
  return inTwoColumns(items).map(({ id, wide, h }) => ({ id, h, grows: false, style: { gridColumn: `span ${wide ? 2 : 1}`, gridRow: `span ${h}` } }));
}
