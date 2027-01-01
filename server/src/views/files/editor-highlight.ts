// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Highlights painted on a textarea: it takes them line by line, in columns of the screen, while tree-sitter and the
// word reader give positions in the string.
import { lineStartsOf } from '@axiboard/shared/text-edits';

/** [start, end, capture], as highlightOnce answers. */
export type Capture = readonly [number, number, string, ...unknown[]];

/** What painting needs of a textarea. */
export interface Paintable {
  readonly plainText: string;
  readonly editBuffer: {
    /** How many columns of the screen a piece of one line takes. */
    measureText(text: string): number;
  };
  addHighlight(line: number, highlight: { start: number; end: number; styleId: number }): void;
  clearAllHighlights(): void;
}

/** A column past the end of any line: the textarea stops at the end. */
const END_OF_LINE = 1_000_000;

/** Above this many characters a file is shown plain: highlighting it at each change would stall the screen. */
export const HIGHLIGHT_LIMIT = 300_000;

/** A line of these alone has a column to each character: nothing of it is to be measured. */
const PLAIN = /^[ -~]*$/;

/** The row a position is on: the last line that starts at it or before. */
function rowOf(starts: readonly number[], index: number): number {
  let low = 0;
  let high = starts.length - 1;
  while (low < high) {
    const middle = Math.ceil((low + high) / 2);
    if (Number(starts[middle]) <= index) low = middle;
    else high = middle - 1;
  }
  return low;
}

interface Spot {
  readonly row: number;
  readonly col: number;
}

/**
 * Where each position of the text is on screen. The edit buffer's own answer reads the text from its top at each ask,
 * too slow for the thousands of pieces of a long file: here a line is measured once, from one piece to the next.
 */
function locator({ plainText: text, editBuffer }: Paintable): (index: number) => Spot {
  const starts = lineStartsOf(text);
  let row = -1;
  let start = 0;
  let plain = true;
  // How far the line is measured, and the columns that took.
  let at = 0;
  let col = 0;
  return (index) => {
    const found = rowOf(starts, index);
    if (found !== row) {
      row = found;
      start = Number(starts[row]);
      plain = PLAIN.test(text.slice(start, (starts[row + 1] ?? text.length + 1) - 1));
      at = start;
      col = 0;
    }
    if (plain) return { row, col: index - start };
    if (index < at) {
      at = start;
      col = 0;
    }
    col += editBuffer.measureText(text.slice(at, index));
    at = index;
    return { row, col };
  };
}

/** Paints pieces of the text as it is now, each over what is painted already; one that starts past the end is left. */
export function painterOf(target: Paintable): (capture: Capture, styleId: number) => void {
  const locate = locator(target);
  const { length } = target.plainText;
  return ([start, end], styleId) => {
    if (start > length) return;
    const from = locate(start);
    const to = locate(Math.min(end, length));
    for (let line = from.row; line <= to.row; line += 1) {
      const span = { start: line === from.row ? from.col : 0, end: line === to.row ? to.col : END_OF_LINE, styleId };
      if (span.end > span.start) target.addHighlight(line, span);
    }
  };
}

export function paintHighlights(target: Paintable, captures: readonly Capture[], styleIdOf: (capture: string) => number | null): void {
  target.clearAllHighlights();
  const paint = painterOf(target);
  for (const capture of captures) {
    const styleId = styleIdOf(capture[2]);
    if (styleId !== null) paint(capture, styleId);
  }
}
