// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// figures.ts — how many figures stand in a line, which ones when not all have a place, and how wide each is. A column is as
// wide as what it says needs, so a short word gives its room to a long one, and more of them fit than in equal columns.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CardFit } from './fit';
import type { Figure } from './types';

/** How long a value is: a longer one is written smaller, and is cut only where that is not enough. */
type ValueLength = 'short' | 'long' | 'longest';

const SHORT = 5;
const LONG = 8;

function lengthOf({ value }: Figure): ValueLength {
  if (value.length <= SHORT) return 'short';
  return value.length <= LONG ? 'long' : 'longest';
}

const wordsOf = ({ value, label }: Figure): string => `${value} ${label}`;

/** The size of the letters of a figure: of its value, by how long it is, and of its word. */
interface FigureFonts {
  value: Readonly<Record<ValueLength, number>>;
  word: number;
}

/** The width of a text about as an app writes it, at a size. */
type WidthOf = (text: string, size: number) => number;

interface FigureLook {
  fonts: FigureFonts;
  widthOf: WidthOf;
  /** The space between a value and its word where they are beside each other; null where the word is under it. */
  beside: number | null;
}

/** How wide a figure is with nothing of it cut. */
function widthOfFigure(figure: Figure, { fonts, widthOf, beside }: FigureLook): number {
  const value = widthOf(figure.value, fonts.value[lengthOf(figure)]);
  const word = widthOf(figure.label, fonts.word);
  return Math.ceil(beside === null ? Math.max(value, word) : value + beside + word);
}

interface FigureRoom {
  width: number;
  /** How many lines there are for them; Infinity where the card grows with them. */
  lines: number;
  gap: number;
  widthOf: (figure: Figure) => number;
}

interface PlacedFigures {
  shown: readonly Figure[];
  /** The ones without a place, which the last figure shown counts. */
  rest: readonly Figure[];
  /** The width of each column. */
  columns: readonly number[];
}

/** In the place of the figures there is no room for. */
const moreFigure = (rest: readonly Figure[]): Figure => ({ key: 'more', value: `+${rest.length}`, label: 'more' });

/** The figures for so many places: all of them, or the ones that matter most first and, in the last place, how many there are more. */
function pick(figures: readonly Figure[], places: number): Pick<PlacedFigures, 'shown' | 'rest'> {
  if (figures.length <= places) return { shown: figures, rest: [] };
  const byWeight = [...figures.filter(({ isFirst }) => isFirst), ...figures.filter(({ isFirst }) => !isFirst)];
  return { shown: byWeight.slice(0, places - 1), rest: byWeight.slice(places - 1) };
}

/** What each column needs, of figures that fill the lines one after the other: as much as the widest in it. */
function needsOf(widths: readonly number[], count: number): number[] {
  return Array.from({ length: Math.min(count, widths.length) }, (_, column) => Math.max(...widths.filter((_width, index) => index % count === column)));
}

const sumOf = (values: readonly number[]): number => values.reduce((sum, value) => sum + value, 0);

/** Shares the room out: what is left goes to every column alike, and what is missing is taken from the widest. */
function shareOut(needs: readonly number[], room: number): number[] {
  const left = room - sumOf(needs);
  if (left >= 0) return needs.map((need) => Math.floor(need + left / needs.length));
  const widths = [...needs];
  let rest = room;
  const narrowestFirst = needs.map((need, column) => ({ need, column })).sort((a, b) => a.need - b.need);
  for (const [done, { need, column }] of narrowestFirst.entries()) {
    const width = Math.min(need, rest / (needs.length - done));
    widths[column] = Math.floor(width);
    rest -= width;
  }
  return widths;
}

/** Fewer than this never, or a figure could not stand beside the count of the others. */
const LEAST = 2;

/** The figures that have a place, in as many columns as fit with nothing cut. */
function placeFigures(figures: readonly Figure[], room: FigureRoom, count = figures.length): PlacedFigures {
  const { width, lines, gap, widthOf } = room;
  const placed = pick(figures, count * lines);
  const needs = needsOf([...placed.shown, ...(placed.rest.length ? [moreFigure(placed.rest)] : [])].map(widthOf), count);
  const free = width - (needs.length - 1) * gap;
  return count <= LEAST || sumOf(needs) <= free ? { ...placed, columns: shareOut(needs, free) } : placeFigures(figures, room, count - 1);
}

/** What the figures count, by name, under each of them: in how many columns they stand, and how many names each has. */
interface PlacedItems {
  columns: number;
  lines: number;
}

/** A card of so many rows has the figures alone. */
const ROWS_ALONE = 4;
/** The least wide a column is with names under it, or too little of them would be read. */
const LEAST_NAME = 64;

const hasItems = (figures: readonly Figure[]): boolean => figures.some(({ items }) => items?.length);

/** The room there is for the names under the figures, all of which are there; null where the figures stand alone. */
function placeItems(fit: CardFit, figures: readonly Figure[], { width, height, gap, widthOf }: Omit<FigureRoom, 'lines'> & { height: number }): PlacedItems | null {
  if (height === Infinity || height <= fit.roomOf(ROWS_ALONE) || !hasItems(figures)) return null;
  const least = Math.max(LEAST_NAME, ...figures.map(widthOf));
  const columns = Math.min(figures.length, Math.max(1, Math.floor((width + gap) / (least + gap))));
  const lines = Math.floor((height / Math.ceil(figures.length / columns) - fit.heights.figures) / fit.heights.row);
  return lines > 0 ? { columns, lines } : null;
}

export type { FigureFonts, FigureLook, PlacedFigures, PlacedItems };
export { ROWS_ALONE, hasItems, lengthOf, moreFigure, placeFigures, placeItems, widthOfFigure, wordsOf };
