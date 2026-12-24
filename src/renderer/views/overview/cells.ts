// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each card goes (shared/src/overview/cells.ts), as the style of a CSS grid.
import type { CSSProperties } from 'react';
import { cellsOf as placesOf, type CellPlace, type WidgetCell } from '../../../../shared/src/overview/cells';
import type { OverviewShape } from '../../../../shared/src/overview/phone-layout';
import type { Placed } from '../../../../shared/src/overview/types';

export type Cell = WidgetCell & { style: CSSProperties };

function styleOf(place: CellPlace, h: number): CSSProperties {
  if (place.shape === 'grid') return { gridColumn: `${place.x + 1} / span ${place.w}`, gridRow: `${place.y + 1} / span ${h}` };
  return place.shape === 'two' ? { gridColumn: `span ${place.wide ? 2 : 1}`, gridRow: `span ${h}` } : {};
}

export const cellsOf = (items: readonly Placed[], shape: OverviewShape): Cell[] =>
  placesOf(items, shape).map(cell => ({ ...cell, style: styleOf(cell.place, cell.h) }));
