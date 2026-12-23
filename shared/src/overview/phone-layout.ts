// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// phone-layout.ts — the same Overview where there is no room for the grid: two columns or one, in reading order,
// and a list to put in order, whose order the grid then follows.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { byPlace, COLUMNS, sharesColumns, stack } from './layout';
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

/** The widgets of the two-column shape: those wider than half the grid take the whole row. */
function inTwoColumns(items: readonly Placed[]): { id: string; wide: boolean }[] {
  return readingOrder(items).map((item) => ({ id: item.id, wide: item.w > COLUMNS / 2 }));
}

/** The column for a widget put last: its own when that leaves it below every other, else that of the lowest one. */
function lastColumn(others: readonly Placed[], item: Placed): number {
  const top = Math.max(0, ...others.map((other) => other.y));
  if (others.some((other) => sharesColumns(other, item) && other.y + other.h > top)) return item.x;
  const lowest = others.reduce((low, other) => (other.y + other.h > low.y + low.h ? other : low), item);
  return Math.min(lowest.x, COLUMNS - item.w);
}

/** Puts a widget at `toIndex` of the reading order: it takes the place of the one that now follows it. */
function moveInOrder(items: readonly Placed[], id: string, toIndex: number): Placed[] {
  const order = readingOrder(items);
  const moved = order.find((item) => item.id === id);
  const to = Math.max(0, Math.min(order.length - 1, toIndex));
  if (!moved || order.indexOf(moved) === to) return stack(order);
  const others = order.filter((item) => item !== moved);
  const next = others.at(to);
  const x = next ? Math.min(next.x, COLUMNS - moved.w) : lastColumn(others, moved);
  others.splice(to, 0, { ...moved, x });
  return stack(others);
}

export type { OverviewShape };
export { shapeFor, readingOrder, inTwoColumns, moveInOrder };
