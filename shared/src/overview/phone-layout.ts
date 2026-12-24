// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// phone-layout.ts — the same Overview where there is no room for the grid: two columns or one, in reading order,
// and a list to put in order, whose order the grid then follows.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { byPlace, COLUMNS, stack } from './layout';
import type { Placed } from './types';

/** How an Overview is drawn: the composed grid, two columns or one. */
type OverviewShape = 'grid' | 'two' | 'one';

const GRID_FROM = 900;
const TWO_FROM = 600;

/** The shape for the width of the area the Overview is in (not of the window). */
function shapeFor(width: number): OverviewShape {
  if (width >= GRID_FROM) return 'grid';
  return width >= TWO_FROM ? 'two' : 'one';
}

function readingOrder(items: readonly Placed[]): Placed[] {
  return [...items].sort(byPlace);
}

/**
 * The widgets of the two-column shape. One wider than half the grid takes the whole row, and so does one that is left alone
 * in its row, which would have a hole beside it. Two in a row are as high as the higher of them.
 */
function inTwoColumns(items: readonly Placed[]): { id: string; wide: boolean; h: number }[] {
  const isNarrow = (item: Placed): boolean => item.w <= COLUMNS / 2;
  const rows: Placed[][] = [];
  for (const item of readingOrder(items)) {
    const row = rows.at(-1);
    if (row?.length === 1 && row.every(isNarrow) && isNarrow(item)) row.push(item);
    else rows.push([item]);
  }
  return rows.flatMap((row) => row.map(({ id }) => ({ id, wide: row.length === 1, h: Math.max(...row.map(({ h }) => h)) })));
}

/** How far a result is from what was asked: each number counts only when those before it are equal. */
type Miss = readonly [index: number, column: number, swapped: number];

const isBetter = (a: Miss, b: Miss): boolean => (a[0] - b[0] || a[1] - b[1] || a[2] - b[2]) < 0;

/** How many pairs of `before` come the other way round in `after`, which holds them all. */
function swappedPairs(before: readonly Placed[], after: readonly Placed[]): number {
  const places = before.map((item) => after.findIndex((other) => other.id === item.id));
  return places.reduce((sum, place, i) => sum + places.slice(i + 1).filter((later) => later < place).length, 0);
}

/**
 * Puts a widget at `toIndex` of the reading order, trying it in every column it fits in.
 * A grid that compacts upwards cannot always hit that index: callers read the order from the result.
 */
function moveInOrder(items: readonly Placed[], id: string, toIndex: number): Placed[] {
  const order = readingOrder(items);
  const moved = order.find((item) => item.id === id);
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (!moved || order.indexOf(moved) === to) return stack(order);
  const others = order.filter((item) => item !== moved);
  // The column it would best keep: that of the widget that now follows it, its own at the end of the list.
  const wanted = others.at(to)?.x ?? moved.x;
  const resultAt = (x: number): { result: Placed[]; miss: Miss } => {
    // Not toSpliced: the engine of the phone app has none.
    const result = stack([...others.slice(0, to), { ...moved, x }, ...others.slice(to)]);
    const index = result.findIndex((item) => item.id === id);
    return { result, miss: [Math.abs(index - to), Math.abs(x - wanted), swappedPairs(others, result)] };
  };
  let best = resultAt(0);
  for (let x = 1; x + moved.w <= COLUMNS; x++) {
    const other = resultAt(x);
    if (isBetter(other.miss, best.miss)) best = other;
  }
  return best.result;
}

export type { OverviewShape };
export { shapeFor, readingOrder, inTwoColumns, moveInOrder };
