// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is drawn at the place of a step: a ring around it, and beside it the
// number the step has in the plan. No words: whoever found the place has none
// to say here.

import type { Point } from '../screen/coordinates';
import type { Mark } from '../screen/marks';

/** From the place to the middle of the number, across and down: near enough to be one with it, and not over it. */
const BESIDE = 24;
/** The number has this much around its middle (common/screen-drawing.ts). */
const NUMBER = 20;

const from = ({ x, y }: Point, across: number, down: number): Point => ({ x: x + across, y: y + down });

/** Where the number of the step may be, as each is liked best: before the place and above it, then the other sides. */
export const sidesOf = (at: Point): Point[] => [from(at, -BESIDE, -BESIDE), from(at, BESIDE, -BESIDE), from(at, -BESIDE, BESIDE), from(at, BESIDE, BESIDE)];

/** What of the screen a number with its middle there fills: that, and its corners. */
export const filledBy = (middle: Point): Point[] => [middle, from(middle, -NUMBER, -NUMBER), from(middle, NUMBER, -NUMBER), from(middle, -NUMBER, NUMBER), from(middle, NUMBER, NUMBER)];

/** `side`: where the number is; without one the place is marked alone. */
export const marksAt = (at: Point, side: Point | undefined, number: number): Mark[] => [
  { kind: 'pointer', at, text: null },
  ...(side ? [{ kind: 'step' as const, at: side, number, text: null }] : []),
];
