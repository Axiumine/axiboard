// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// geometry.ts — boxes and points of a board.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Box, Point } from './types';

const centerOf = ([x, y, w, h]: Box): Point => [x + w / 2, y + h / 2];
const touches = (a: Box, b: Box): boolean => a[0] < b[0] + b[2] && b[0] < a[0] + a[2] && a[1] < b[1] + b[3] && b[1] < a[1] + a[3];
/** Whether `inner` is all in `outer`. */
const encloses = (outer: Box, inner: Box): boolean => inner[0] >= outer[0] && inner[1] >= outer[1] && inner[0] + inner[2] <= outer[0] + outer[2] && inner[1] + inner[3] <= outer[1] + outer[3];
const isIn = ([x, y, w, h]: Box, [px, py]: Point): boolean => px >= x && px <= x + w && py >= y && py <= y + h;
const grown = ([x, y, w, h]: Box, by: number): Box => [x - by, y - by, w + by * 2, h + by * 2];
const moved = ([x, y, w, h]: Box, dx: number, dy: number): Box => [x + dx, y + dy, w, h];

/** The box, if there is one, as a list to spread: a flatMap of boxes would take them apart. */
const listed = (box: Box | null | undefined): Box[] => (box ? [box] : []);

/** Whether the way from one point to another enters a box; along its border it does not. */
function crosses([x, y, w, h]: Box, [ax, ay]: Point, [bx, by]: Point): boolean {
  let from = 0;
  let to = 1;
  const sides: readonly Point[] = [
    [ax - bx, ax - x],
    [bx - ax, x + w - ax],
    [ay - by, ay - y],
    [by - ay, y + h - ay],
  ];
  for (const [step, room] of sides) {
    if (step === 0) {
      if (room <= 0) return false;
    } else if (step < 0) from = Math.max(from, room / step);
    else to = Math.min(to, room / step);
  }
  return to - from > 1e-6;
}

/** The box around all of them, or null for none. */
function around(boxes: readonly Box[]): Box | null {
  const [first, ...rest] = boxes;
  if (!first) return null;
  let [left, top] = first;
  let right = left + first[2];
  let bottom = top + first[3];
  for (const [x, y, w, h] of rest) {
    left = Math.min(left, x);
    top = Math.min(top, y);
    right = Math.max(right, x + w);
    bottom = Math.max(bottom, y + h);
  }
  return [left, top, right - left, bottom - top];
}

/** The box around a point list, which may have no height or no width. */
const aroundPoints = (points: readonly Point[]): Box | null => around(points.map(([x, y]) => [x, y, 0, 0]));

/** The room that a box takes once it is turned around its middle. */
function turned(box: Box, degrees = 0): Box {
  if (degrees % 180 === 0) return box;
  const angle = (degrees * Math.PI) / 180;
  const [cx, cy] = centerOf(box);
  const w = Math.abs(box[2] * Math.cos(angle)) + Math.abs(box[3] * Math.sin(angle));
  const h = Math.abs(box[2] * Math.sin(angle)) + Math.abs(box[3] * Math.cos(angle));
  return [cx - w / 2, cy - h / 2, w, h];
}

/** To the whole pixel, and with no -0: what is saved is short and compares well. */
const rounded = (value: number): number => Math.round(value) + 0;
const roundedBox = ([x, y, w, h]: Box): Box => [rounded(x), rounded(y), rounded(w), rounded(h)];

export { around, aroundPoints, centerOf, crosses, encloses, grown, isIn, listed, moved, rounded, roundedBox, touches, turned };
