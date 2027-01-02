// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// snap.ts — where something that is dragged or stretched comes to rest near the others: on their edges and their middles,
// or as far from its neighbour as that one is from the next. The guides say what it was lined up with.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Box } from './types';

interface Guide {
  axis: 'x' | 'y';
  at: number;
}
interface Snap {
  dx: number;
  dy: number;
  guides: Guide[];
}

/** 0 for across, 1 for down. */
type Way = 0 | 1;
const startOf = (box: Box, way: Way): number => (way === 0 ? box[0] : box[1]);
const sizeOf = (box: Box, way: Way): number => (way === 0 ? box[2] : box[3]);
const endOf = (box: Box, way: Way): number => startOf(box, way) + sizeOf(box, way);
const linesOf = (box: Box, way: Way): number[] => [startOf(box, way), startOf(box, way) + sizeOf(box, way) / 2, endOf(box, way)];

interface Nearest {
  by: number;
  at: number;
}

/** The nearest of the lines to one of mine, within `reach`. */
function nearestLine(mine: readonly number[], others: readonly Box[], way: Way, reach: number): Nearest | null {
  let best: Nearest | null = null;
  for (const other of others) {
    for (const at of linesOf(other, way)) {
      for (const own of mine) if (Math.abs(at - own) <= Math.abs(best?.by ?? reach)) best = { by: at - own, at };
    }
  }
  return best;
}

const overlaps = (a: Box, b: Box, way: Way): boolean => startOf(a, way) < endOf(b, way) && startOf(b, way) < endOf(a, way);

/** The places that leave the same room after two neighbours, or before them. */
function gapPlaces(box: Box, a: Box, b: Box, way: Way): number[] {
  const gap = startOf(b, way) - endOf(a, way);
  return gap > 0 ? [endOf(b, way) + gap, startOf(a, way) - gap - sizeOf(box, way)] : [];
}

/** The same room to a neighbour as that one has to the next, before or after it. */
function nearestGap(box: Box, others: readonly Box[], way: Way, reach: number): Nearest | null {
  const row = others.filter((other) => overlaps(box, other, way === 0 ? 1 : 0)).sort((a, b) => startOf(a, way) - startOf(b, way));
  const places = row.slice(1).flatMap((next, i) => gapPlaces(box, row[i] ?? next, next, way));
  let best: Nearest | null = null;
  for (const wanted of places) {
    const by = wanted - startOf(box, way);
    if (Math.abs(by) <= Math.abs(best?.by ?? reach)) best = { by, at: wanted };
  }
  return best;
}

/** How much more `box` moves to line up with `others`, and the guides to draw. */
function snap(box: Box, others: readonly Box[], reach: number): Snap {
  const guides: Guide[] = [];
  const by = ([0, 1] as const).map((way) => {
    const found = nearestLine(linesOf(box, way), others, way, reach) ?? nearestGap(box, others, way, reach);
    if (!found) return 0;
    guides.push({ axis: way === 0 ? 'x' : 'y', at: found.at });
    return found.by;
  });
  return { dx: by[0] ?? 0, dy: by[1] ?? 0, guides };
}

/** The same for the edges that are dragged to stretch a box: `edges` are the places they are at. */
function snapEdge(at: number, others: readonly Box[], axis: 'x' | 'y', reach: number): { at: number; guide: Guide | null } {
  const found = nearestLine([at], others, axis === 'x' ? 0 : 1, reach);
  return found ? { at: found.at, guide: { axis, at: found.at } } : { at, guide: null };
}

export type { Guide, Snap };
export { snap, snapEdge };
