// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// fit.ts — how much of a widget its card has room for. A row is never cut in half: what does not fit is counted in
// “+N more”. Each app gives the sizes of its own card: a row for a finger is higher than one for a mouse.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.

/** The parts of a card's content. */
interface PartHeights {
  row: number;
  /** A row with a line under its text. */
  tall: number;
  /** Each more line of the text under a row's own. */
  under: number;
  bar: number;
  /** A line of figures, and the space under it. */
  figures: number;
  /** One line that is only read: the heading over the rows, and the note. */
  line: number;
  /** “+N more”, which is pressed. */
  more: number;
  /** What could not be read, with its button. */
  trouble: number;
  /** Why, under what could not be read. */
  why: number;
  /** The field for a new todo. */
  field: number;
}

interface CardSizes {
  /** A row of the grid and the space to the next one, and that space. */
  pitch: number;
  gap: number;
  /** Those of a card, over and under its content. */
  borders: number;
  head: number;
  foot: number;
  /** Those of a card two rows high, which is one line under its title: the rest of it would not fit. */
  lowHead: number;
  lowFoot: number;
  heights: PartHeights;
  /** The space under a line of figures, which the last one does without; between two of them there is that of a column. */
  figuresGap: number;
  columnGap: number;
  /** The least width of a figure: in a wide card, in a narrow one, and with its word beside it. */
  wideFigure: number;
  narrowFigure: number;
  inlineFigure: number;
  /** A content less wide than this is that of a narrow card. */
  narrow: number;
}

interface Fit { from: number; count: number; more: number }

const LOW = 2;

/** How many of these rows fit, from the first, each of them whole. */
function rowsThatFit(height: number, rowHeights: readonly number[]): number {
  let left = height;
  const cut = rowHeights.findIndex((row) => {
    left -= row;
    return left < 0;
  });
  return cut < 0 ? rowHeights.length : cut;
}

/** What the cards of an app have room for. Its functions can be taken out of it. */
class CardFit {
  readonly #sizes: CardSizes;
  /** The least the rows need: one, and the line that counts the others. What stands around them gives way to it. */
  readonly least: number;

  constructor(sizes: CardSizes) {
    this.#sizes = sizes;
    this.least = sizes.heights.row + sizes.heights.more;
  }

  get heights(): PartHeights {
    return this.#sizes.heights;
  }

  /** The height of a card of `h` rows, and the room for its content. */
  readonly heightOf = (h: number): number => h * this.#sizes.pitch - this.#sizes.gap;
  readonly isLow = (h: number): boolean => h <= LOW;
  readonly roomOf = (h: number): number => {
    const { borders, head, foot, lowHead, lowFoot } = this.#sizes;
    return this.heightOf(h) - borders - (this.isLow(h) ? lowHead + lowFoot : head + foot);
  };

  readonly isNarrow = (width: number): boolean => width < this.#sizes.narrow;

  /** How many figures a line has room for. */
  readonly figuresIn = (width: number): number => this.#columnsOf(width, this.isNarrow(width) ? this.#sizes.narrowFigure : this.#sizes.wideFigure);
  readonly inlineFiguresIn = (width: number): number => this.#columnsOf(width, this.#sizes.inlineFigure);
  /** Where a figure over its word has no room, the word goes beside it. */
  readonly isInline = (height: number): boolean => height < this.heights.figures - this.#sizes.figuresGap;
  /** How many lines of figures fit: one at least. */
  readonly linesOfFigures = (height: number): number => Math.max(1, Math.floor((height + this.#sizes.figuresGap) / this.heights.figures));

  /**
   * Which rows to show of the `total` there are, over the line that counts the others: never less than the rows given. The
   * first `done` of them are done: where there is no room for all, they give way to the ones still to do, the last of them last.
   */
  readonly fitRows = (height: number, rowHeights: readonly number[], { total = 0, done = 0 }: { total?: number; done?: number } = {}): Fit => {
    const all = Math.max(total, rowHeights.length);
    if (rowsThatFit(height, rowHeights) >= all) return { from: 0, count: rowHeights.length, more: 0 };
    const room = height - this.heights.more;
    const countFrom = (from: number): number => rowsThatFit(room, rowHeights.slice(from));
    let from = 0;
    while (from < done && from + countFrom(from) < rowHeights.length) from += 1;
    const count = countFrom(from);
    return { from, count, more: all - count };
  };

  /** The parts around the rows there is room for, the first to give way last in the list, and the room left for the rows. */
  readonly roomForRows = <P extends keyof PartHeights>(height: number, parts: readonly P[]): { room: number; parts: readonly P[] } => {
    const room = height - parts.reduce((sum, part) => sum + this.heights[part], 0);
    return room >= this.least || !parts.length ? { room, parts } : this.roomForRows(height, parts.slice(0, -1));
  };

  /** Two at least, or a figure could not stand beside the count of the others. */
  #columnsOf(width: number, least: number): number {
    const { columnGap } = this.#sizes;
    return Math.max(2, Math.floor((width + columnGap) / (least + columnGap)));
  }
}

export type { CardSizes, Fit, PartHeights };
export { CardFit, rowsThatFit };
