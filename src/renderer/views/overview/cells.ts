// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each card goes (shared/src/overview/cells.ts), as the style of a CSS grid.
import type { CSSProperties } from 'react';
import { cellsOf as placesOf, type CellPlace, type WidgetCell } from '../../../../shared/src/overview/cells';
import { byPlace, stack } from '../../../../shared/src/overview/layout';
import type { OverviewShape } from '../../../../shared/src/overview/phone-layout';
import type { Placed } from '../../../../shared/src/overview/types';

export type Cell = WidgetCell & { style: CSSProperties };

function styleOf(place: CellPlace, h: number): CSSProperties {
  if (place.shape === 'grid') return { gridColumn: `${place.x + 1} / span ${place.w}`, gridRow: `${place.y + 1} / span ${h}` };
  return place.shape === 'two' ? { gridColumn: `span ${place.wide ? 2 : 1}`, gridRow: `span ${h}` } : {};
}

export const cellsOf = (items: readonly Placed[], shape: OverviewShape): Cell[] => placesOf(items, shape).map((cell) => ({ ...cell, style: styleOf(cell.place, cell.h) }));

const rowOf = (style: CSSProperties, y: number, h: number): CSSProperties => ({ ...style, gridRow: `${y + 1} / span ${h}` });

/**
 * The same cells where a card takes `rows` of its rows, those its content fills: the ones under it come up
 * (use-fit-rows.ts measures them). A card not measured keeps its height.
 */
export function fittedCells(cells: readonly Cell[], rows: ReadonlyMap<string, number>): Cell[] {
  const height = (cell: Cell): number => rows.get(cell.id) ?? cell.h;
  const placed = cells.flatMap((cell) => (cell.place.shape === 'grid' ? [{ id: cell.id, x: cell.place.x, y: cell.place.y, w: cell.place.w, h: height(cell) }] : []));
  const tops = new Map(stack(placed.toSorted(byPlace)).map(({ id, y }) => [id, y]));
  return cells.map((cell) => {
    if (cell.place.shape === 'one' || (height(cell) === cell.h && tops.get(cell.id) === (cell.place.shape === 'grid' ? cell.place.y : undefined))) return cell;
    const top = tops.get(cell.id);
    return { ...cell, style: top === undefined ? { ...cell.style, gridRow: `span ${height(cell)}` } : rowOf(cell.style, top, height(cell)) };
  });
}
