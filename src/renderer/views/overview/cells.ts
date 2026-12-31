// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each card goes (shared/src/overview/cells.ts), as the style of a CSS grid.
import type { CSSProperties } from 'react';
import { cellsOf as placesOf, type CellPlace, type WidgetCell } from '../../../../shared/src/overview/cells';
import { byPlace, stack } from '../../../../shared/src/overview/layout';
import type { OverviewShape } from '../../../../shared/src/overview/phone-layout';
import type { Placed } from '../../../../shared/src/overview/types';
import { cardFit } from './fit';

export type Cell = WidgetCell & { style: CSSProperties };

function styleOf(place: CellPlace, h: number): CSSProperties {
  if (place.shape === 'grid') return { gridColumn: `${place.x + 1} / span ${place.w}`, gridRow: `${place.y + 1} / span ${h}` };
  return place.shape === 'two' ? { gridColumn: `span ${place.wide ? 2 : 1}`, gridRow: `span ${h}` } : {};
}

export const cellsOf = (items: readonly Placed[], shape: OverviewShape): Cell[] => placesOf(items, shape).map((cell) => ({ ...cell, style: styleOf(cell.place, cell.h) }));

/** A fitted grid has rows of FIT_UNIT px and no gap of its own (overview.css): each card keeps the gap under it. */
export const FIT_UNIT = 4;
const GAP = 12;

/** The fine rows a card `height` pixels tall takes, with the space under it. */
export const fitRowsOf = (height: number): number => Math.ceil((height + GAP) / FIT_UNIT);

/** A card of `h` rows of the layout, in fine rows. */
const wholeOf = (h: number): number => fitRowsOf(cardFit.heightOf(h));

/**
 * The same cells in fine rows, where a card takes `rows` of them, those its content fills: the ones under it come up
 * (use-fit-rows.ts measures them). A card not measured keeps the height of its layout, and with none measured the
 * cells are those given.
 */
export function fittedCells(cells: readonly Cell[], rows: ReadonlyMap<string, number>): readonly Cell[] {
  if (!rows.size) return cells;
  const height = (cell: Cell): number => rows.get(cell.id) ?? wholeOf(cell.h);
  const placed = cells.flatMap((cell) => (cell.place.shape === 'grid' ? [{ id: cell.id, x: cell.place.x, y: wholeOf(cell.place.y), w: cell.place.w, h: height(cell) }] : []));
  const tops = new Map(stack(placed.toSorted(byPlace)).map(({ id, y }) => [id, y]));
  return cells.map((cell) => {
    if (cell.place.shape === 'one') return cell;
    const top = tops.get(cell.id);
    const gridRow = top === undefined ? `span ${height(cell)}` : `${top + 1} / span ${height(cell)}`;
    return { ...cell, style: { ...cell.style, gridRow, '--ov-w-h': `${cardFit.heightOf(cell.h)}px` } };
  });
}
