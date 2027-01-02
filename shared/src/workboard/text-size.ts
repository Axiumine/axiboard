// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// text-size.ts — about how large a box has to be to show a text. Whoever places something with no screen to measure on (an
// agent, a diagram) sizes it with this: a little large rather than cut.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { Point } from './types';

/** The width of a character and the height of a line, as parts of the size of the letters. */
const CHAR = 0.56;
const LINE = 1.45;

/** How many lines a text takes in a width, and how wide the widest of them is. */
function linesIn(text: string, size: number, width: number): { lines: number; widest: number } {
  const most = Math.max(1, Math.floor(width / (size * CHAR)));
  let lines = 0;
  let widest = 0;
  for (const line of text.split('\n')) {
    const length = Array.from(line).length;
    lines += Math.max(1, Math.ceil(length / most));
    widest = Math.max(widest, Math.min(length, most));
  }
  return { lines, widest: widest * size * CHAR };
}

interface Fit {
  /** The size of the letters. */
  size: number;
  /** The smallest the box is, and the widest it grows. */
  min: Point;
  most: number;
  /** What is left empty around the text, both sides together. */
  pad: number;
}

/** The box for a text: as wide as its longest line up to `most`, and as high as its lines ask. */
function fitBox(text: string, { size, min, most, pad }: Fit): Point {
  const width = Math.min(most, Math.max(min[0], Math.ceil(linesIn(text, size, most - pad).widest + pad)));
  const { lines } = linesIn(text, size, width - pad);
  return [width, Math.max(min[1], Math.ceil(lines * size * LINE + pad))];
}

export type { Fit };
export { fitBox };
