// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What is drawn at the place of a step: a ring around it, and beside it the
// number the step has in the plan. No words: whoever found the place has none
// to say here.

import type { Area, Point } from '../screen/coordinates';
import type { Mark } from '../screen/marks';

/** From the place to the middle of the number, across and down: near enough to be one with it, and not over it. */
const BESIDE = 24;
/** The number has this much around its middle (common/screen-drawing.ts). */
const NUMBER = 20;

/** Before the place, or after it where the window has no room before. */
const beside = (at: number, from: number): number => (at - BESIDE - NUMBER < from ? at + BESIDE : at - BESIDE);

export function marksAt(at: Point, number: number, window: Area): Mark[] {
  return [
    { kind: 'pointer', at, text: null },
    { kind: 'step', at: { x: beside(at.x, window.x), y: beside(at.y, window.y) }, number, text: null },
  ];
}
