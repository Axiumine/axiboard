// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How much of a widget its card has room for. A row is never cut in half: what does not fit is counted in “+N more”.
// The heights are those of overview.css, in pixels.

/** A row of the grid and the space to the next one. */
const PITCH = 40;
const GAP = 12;
const BORDERS = 2;
const HEAD = 40;
const FOOT = 10;

/** The parts of a card's content. */
export const HEIGHTS = {
  row: 28,
  /** A row with a line under its text. */
  tall: 48,
  bar: 26,
  /** A line of figures, and the space under it. */
  figures: 51,
  /** One line: the heading over the rows, “+N more”, the note, and what could not be read. */
  line: 24,
  /** Why, under what could not be read. */
  why: 18,
  /** The field for a new todo. */
  field: 36,
} as const;

/** The height of a card of `h` rows, and the room for its content. */
export const heightOf = (h: number): number => h * PITCH - GAP;
export const roomOf = (h: number): number => heightOf(h) - BORDERS - HEAD - FOOT;

/** How many of these rows fit, from the first, each of them whole. */
export function rowsThatFit(height: number, rowHeights: readonly number[]): number {
  let left = height;
  const cut = rowHeights.findIndex((row) => {
    left -= row;
    return left < 0;
  });
  return cut < 0 ? rowHeights.length : cut;
}

export interface Fit { from: number; count: number; more: number }

/**
 * Which rows to show of the `total` there are, over the line that counts the others. The first `done` of them are done:
 * where there is no room for all, they give way to the ones still to do, the last of them last.
 */
export function fitRows(height: number, rowHeights: readonly number[], { total = rowHeights.length, done = 0 }: { total?: number; done?: number } = {}): Fit {
  if (rowsThatFit(height, rowHeights) >= total) return { from: 0, count: rowHeights.length, more: 0 };
  const room = height - HEIGHTS.line;
  const countFrom = (from: number): number => rowsThatFit(room, rowHeights.slice(from));
  let from = 0;
  while (from < done && from + countFrom(from) < rowHeights.length) from += 1;
  const count = countFrom(from);
  return { from, count, more: total - count };
}

/** The least the rows need: one, and the line that counts the others. What stands around them gives way to it. */
export const LEAST = HEIGHTS.row + HEIGHTS.line;

/** The parts around the rows there is room for, the first to give way last in the list, and the room left for the rows. */
export function roomForRows<P extends 'field' | 'line' | 'figures'>(height: number, parts: readonly P[]): { room: number; parts: readonly P[] } {
  const room = height - parts.reduce((sum, part) => sum + HEIGHTS[part], 0);
  return room >= LEAST || !parts.length ? { room, parts } : roomForRows(height, parts.slice(0, -1));
}
