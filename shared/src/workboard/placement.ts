// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// placement.ts — where something goes when nobody said where: as near as it can be to where it was asked for, over nothing.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import { around, grown, roundedBox, touches } from './geometry';
import type { Box, Point, Side } from './types';

const GAP = 24;
const STEP = 40;
/** How far it looks, in steps: past that it goes under everything. */
const RINGS = 40;

/** The places around one at `ring` steps from it, the right and the bottom first. */
function ringOf(ring: number): Point[] {
  if (ring === 0) return [[0, 0]];
  const along = Array.from({ length: ring * 2 + 1 }, (_, index) => index - ring);
  const all: Point[] = [...along.map((y): Point => [ring, y]), ...along.map((x): Point => [x, ring]), ...along.map((y): Point => [-ring, y]), ...along.map((x): Point => [x, -ring])];
  return all.sort((a, b) => Math.hypot(...a) - Math.hypot(...b));
}

const isFree = (box: Box, taken: readonly Box[]): boolean => !taken.some((other) => touches(grown(box, GAP / 2), other));

/** The free place of `size` nearest to `from`, its corner. */
function freeBox(taken: readonly Box[], size: Point, from: Point): Box {
  const [w, h] = size;
  for (let ring = 0; ring <= RINGS; ring++) {
    for (const [across, down] of ringOf(ring)) {
      const box: Box = [from[0] + across * STEP, from[1] + down * STEP, w, h];
      if (isFree(box, taken)) return roundedBox(box);
    }
  }
  const all = around(taken);
  return roundedBox([from[0], all ? all[1] + all[3] + GAP : from[1], w, h]);
}

/** The corner of something of `size` on a side of `box`, in line with its middle. */
function beside([x, y, w, h]: Box, [width, height]: Point, side: Side): Point {
  const middle: Point = [x + (w - width) / 2, y + (h - height) / 2];
  if (side === 'e') return [x + w + GAP * 2, middle[1]];
  if (side === 'w') return [x - width - GAP * 2, middle[1]];
  return side === 's' ? [middle[0], y + h + GAP * 2] : [middle[0], y - height - GAP * 2];
}

export { GAP, beside, freeBox };
