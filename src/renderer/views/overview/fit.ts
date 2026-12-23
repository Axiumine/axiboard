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
/** Those of a card two rows high, which is one line under its title: the rest of it would not fit. */
const LOW = 2;
const LOW_HEAD = 30;
const LOW_FOOT = 6;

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
export const isLow = (h: number): boolean => h <= LOW;
export const roomOf = (h: number): number => heightOf(h) - BORDERS - (isLow(h) ? LOW_HEAD + LOW_FOOT : HEAD + FOOT);

/** The space under a line of figures, which the last one does without; between two of them there is that of a column. */
const FIGURES_GAP = 8;
const COLUMN_GAP = 12;
/** The least width of a figure: in a wide card, in a narrow one, and with its word beside it. */
const WIDE_FIGURE = 84;
const NARROW_FIGURE = 76;
const INLINE_FIGURE = 104;
/** The content of a card 460 px wide, where overview.css makes the figures smaller. */
const NARROW = 430;

/** Two at least, or a figure could not stand beside the count of the others. */
const columnsOf = (width: number, least: number): number => Math.max(2, Math.floor((width + COLUMN_GAP) / (least + COLUMN_GAP)));

/** How many figures a line has room for. */
export const figuresIn = (width: number): number => columnsOf(width, width < NARROW ? NARROW_FIGURE : WIDE_FIGURE);
export const inlineFiguresIn = (width: number): number => columnsOf(width, INLINE_FIGURE);

/** Where a figure over its word has no room, the word goes beside it. */
export const isInline = (height: number): boolean => height < HEIGHTS.figures - FIGURES_GAP;
/** How many lines of figures fit: one at least. */
export const linesOfFigures = (height: number): number => Math.max(1, Math.floor((height + FIGURES_GAP) / HEIGHTS.figures));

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
 * Which rows to show of the `total` there are, over the line that counts the others: never less than the rows given. The
 * first `done` of them are done: where there is no room for all, they give way to the ones still to do, the last of them last.
 */
export function fitRows(height: number, rowHeights: readonly number[], { total = 0, done = 0 }: { total?: number; done?: number } = {}): Fit {
  const all = Math.max(total, rowHeights.length);
  if (rowsThatFit(height, rowHeights) >= all) return { from: 0, count: rowHeights.length, more: 0 };
  const room = height - HEIGHTS.line;
  const countFrom = (from: number): number => rowsThatFit(room, rowHeights.slice(from));
  let from = 0;
  while (from < done && from + countFrom(from) < rowHeights.length) from += 1;
  const count = countFrom(from);
  return { from, count, more: all - count };
}

/** The least the rows need: one, and the line that counts the others. What stands around them gives way to it. */
export const LEAST = HEIGHTS.row + HEIGHTS.line;

/** The parts around the rows there is room for, the first to give way last in the list, and the room left for the rows. */
export function roomForRows<P extends 'field' | 'line' | 'figures'>(height: number, parts: readonly P[]): { room: number; parts: readonly P[] } {
  const room = height - parts.reduce((sum, part) => sum + HEIGHTS[part], 0);
  return room >= LEAST || !parts.length ? { room, parts } : roomForRows(height, parts.slice(0, -1));
}
