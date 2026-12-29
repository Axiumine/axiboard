// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Tree-sitter's highlights painted on a textarea: it takes them line by line, in columns of the screen, while
// tree-sitter gives positions in the string.

/** [start, end, capture], as highlightOnce answers. */
export type Capture = readonly [number, number, string, ...unknown[]];

/** What painting needs of a textarea. */
export interface Paintable {
  readonly editBuffer: {
    stringIndexToCellOffset(index: number): number;
    offsetToPosition(offset: number): { row: number; col: number } | null;
  };
  addHighlight(line: number, highlight: { start: number; end: number; styleId: number }): void;
  clearAllHighlights(): void;
}

/** A column past the end of any line: the textarea stops at the end. */
const END_OF_LINE = 1_000_000;

/** Above this many characters a file is shown plain: highlighting it at each change would stall the screen. */
export const HIGHLIGHT_LIMIT = 300_000;

function positionOf({ editBuffer }: Paintable, index: number): { row: number; col: number } | null {
  return editBuffer.offsetToPosition(editBuffer.stringIndexToCellOffset(index));
}

function paintOne(target: Paintable, [start, end]: Capture, styleId: number): void {
  const from = positionOf(target, start);
  const to = positionOf(target, end);
  if (!from || !to) return;
  for (let line = from.row; line <= to.row; line += 1) {
    const span = { start: line === from.row ? from.col : 0, end: line === to.row ? to.col : END_OF_LINE, styleId };
    if (span.end > span.start) target.addHighlight(line, span);
  }
}

export function paintHighlights(target: Paintable, captures: readonly Capture[], styleIdOf: (capture: string) => number | null): void {
  target.clearAllHighlights();
  for (const capture of captures) {
    const styleId = styleIdOf(capture[2]);
    if (styleId !== null) paintOne(target, capture, styleId);
  }
}
