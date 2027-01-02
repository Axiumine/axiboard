// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the cards of the Session Overview go on a screen of characters: the layouts of the desktop, in whole columns
// and rows. "Grid (fit)" has pages; the others scroll to keep the card in front on screen. A card is never smaller than
// a program can use: fewer columns or rows are shown instead. And where the cursor goes from a card.
import type { OverviewLayoutMode } from '@axiboard/shared/session-overview';
import { LEAST } from '../terminal/attachment';
import type { Item, Shown } from './model';

/** A card's line of title, and under it the smallest terminal a program takes. */
export const CARD_LEAST = { width: LEAST.cols, height: LEAST.rows + 1 };

export interface Grid {
  readonly mode: OverviewLayoutMode;
  readonly cols: number;
  readonly rows: number;
  /** The groups have a line of heading. */
  readonly grouped: boolean;
}

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Cell {
  readonly item: Item;
  readonly x: number;
  readonly y: number;
  readonly width: number;
  readonly height: number;
}

export interface Heading {
  readonly group: Shown;
  readonly y: number;
}

export interface Arranged {
  readonly cells: readonly Cell[];
  readonly headings: readonly Heading[];
  /** From 0; only the fitted grid has more than one. */
  readonly page: number;
  readonly pages: number;
  /** To give back at the next draw: the page, or the first line or column shown. */
  readonly offset: number;
  /** Every item by line and column, those off screen too. */
  readonly matrix: readonly (readonly Item[])[];
  /** The item a page further, and a page back (its first, and its last). */
  readonly next: string | null;
  readonly previous: string | null;
  readonly back: string | null;
}

/** The item in front, and where the last draw was. */
export interface At {
  readonly front: string | null;
  readonly offset: number;
}

/** Nothing on screen: before the first draw, and with no card or no room. */
export const NOTHING_PLACED: Arranged = { cells: [], headings: [], page: 0, pages: 1, offset: 0, matrix: [], next: null, previous: null, back: null };

/** As many as asked that leave each at least `least` of the room, and one at least. */
const fit = (asked: number, room: number, { least, gap }: { least: number; gap: number }): number => Math.max(1, Math.min(asked, Math.floor((room + gap) / (least + gap))));

const clamp = (value: number, least: number, most: number): number => Math.max(least, Math.min(most, value));

const chunks = <T>(items: readonly T[], size: number): T[][] => Array.from({ length: Math.ceil(items.length / size) }, (_, at) => items.slice(at * size, (at + 1) * size));

/** A row of cards of one group, or a collapsed group's heading. */
interface Line {
  readonly group: Shown;
  readonly items: readonly Item[];
}

interface Room extends Size {
  readonly rows: number;
  readonly grouped: boolean;
  /** The cards of a page share its height (the fitted grid, grouped), instead of keeping that of `rows`. */
  readonly fill: boolean;
}

/** A line of heading goes over the first line of each group, and stands for a collapsed one. */
const opens = (lines: readonly Line[], at: number, grouped: boolean): boolean => grouped && (Boolean(lines[at]?.group.folded) || lines[at - 1]?.group !== lines[at]?.group);

function measure(lines: readonly Line[], room: Room): { cards: number; height: number; tall: number } {
  const headings = lines.filter((_, at) => opens(lines, at, room.grouped)).length;
  const cards = lines.filter((line) => !line.group.folded).length;
  const tall = Math.floor((room.height - headings) / Math.max(1, room.fill ? cards : room.rows));
  return { cards, height: headings + cards * tall, tall };
}

function fits(lines: readonly Line[], room: Room): boolean {
  const { cards, height, tall } = measure(lines, room);
  return cards <= room.rows && height <= room.height && (cards === 0 || tall >= CARD_LEAST.height);
}

/** The lines from one of them that fit together: one at least. */
function windowFrom(lines: readonly Line[], from: number, room: Room): Line[] {
  let to = from + 1;
  while (to < lines.length && fits(lines.slice(from, to + 1), room)) to++;
  return lines.slice(from, to);
}

function pagesOf(lines: readonly Line[], room: Room): Line[][] {
  const pages: Line[][] = [];
  for (let from = 0; from < lines.length;) {
    const page = windowFrom(lines, from, room);
    pages.push(page);
    from += page.length;
  }
  return pages;
}

function placed(lines: readonly Line[], room: Room, cardWidth: number): Pick<Arranged, 'cells' | 'headings'> {
  const { tall } = measure(lines, room);
  const cells: Cell[] = [];
  const headings: Heading[] = [];
  let y = 0;
  lines.forEach(({ group, items }, at) => {
    const heading = opens(lines, at, room.grouped);
    if (group.folded) cells.push(...items.map((item) => ({ item, x: 0, y, width: room.width, height: 1 })));
    else if (heading) headings.push({ group, y });
    y += Number(heading);
    if (group.folded) return;
    cells.push(...items.map((item, col) => ({ item, x: col * (cardWidth + 1), y, width: cardWidth, height: tall })));
    y += tall;
  });
  return { cells, headings };
}

const keyOfFirst = (lines: readonly Line[] | undefined): string | null => lines?.[0]?.items[0]?.key ?? null;

const lineOf = (lines: readonly Line[], key: string | null): number => lines.findIndex((line) => line.items.some((item) => item.key === key));

function paged(lines: readonly Line[], room: Room, { front, offset, cardWidth }: At & { cardWidth: number }): Omit<Arranged, 'matrix'> {
  const pages = pagesOf(lines, room);
  const found = pages.findIndex((page) => lineOf(page, front) >= 0);
  const page = found < 0 ? clamp(offset, 0, pages.length - 1) : found;
  const last = pages[page - 1]?.flatMap((line) => line.items).at(-1)?.key ?? null;
  return { ...placed(pages.slice(page, page + 1).flat(), room, cardWidth), page, pages: pages.length, offset: page, next: keyOfFirst(pages[page + 1]), previous: keyOfFirst(pages[page - 1]), back: last };
}

/** The first line shown: the one before, moved as little as keeps the item in front on screen and no room empty. */
function scrolledTo(lines: readonly Line[], room: Room, { front, offset }: At): number {
  const wanted = lineOf(lines, front);
  let from = clamp(wanted < 0 ? offset : Math.min(offset, wanted), 0, lines.length - 1);
  while (from + windowFrom(lines, from, room).length <= wanted) from++;
  while (from > 0 && from - 1 + windowFrom(lines, from - 1, room).length >= lines.length) from--;
  return from;
}

function scrolled(lines: readonly Line[], room: Room, { front, offset, cardWidth }: At & { cardWidth: number }): Omit<Arranged, 'matrix'> {
  const from = scrolledTo(lines, room, { front, offset });
  const shown = windowFrom(lines, from, room);
  const next = keyOfFirst(lines.slice(Math.min(from + shown.length, lines.length - 1)));
  const previous = keyOfFirst(lines.slice(Math.max(0, from - shown.length)));
  return { ...placed(shown, room, cardWidth), page: 0, pages: 1, offset: from, next, previous, back: previous };
}

/** The layouts that go down: rows of cards, each group on rows of its own. */
function downwards(groups: readonly Shown[], grid: Grid, { size, at }: { size: Size; at: At }): Arranged {
  const cols = grid.mode === 'rows' ? 1 : fit(grid.cols, size.width, { least: CARD_LEAST.width, gap: 1 });
  const rows = fit(grid.rows, size.height, { least: CARD_LEAST.height, gap: 0 });
  const lines = groups.flatMap((group) => chunks(group.items, group.folded ? 1 : cols).map((items) => ({ group, items })));
  if (!lines.length) return NOTHING_PLACED;
  const cardWidth = Math.floor((size.width - (cols - 1)) / cols);
  const pagedGrid = grid.mode === 'grid-fit';
  const room = { ...size, rows, grouped: grid.grouped, fill: pagedGrid && grid.grouped };
  const made = (pagedGrid ? paged : scrolled)(lines, room, { ...at, cardWidth });
  return { ...made, matrix: lines.map((line) => line.items) };
}

/** The first item of a column, of the nearest there is. There is a column, and none is empty. */
function topOf(columns: readonly (readonly Item[])[], at: number): string {
  const tops = columns.flatMap((column) => column.slice(0, 1).map((item) => item.key));
  return String(tops[clamp(at, 0, tops.length - 1)]);
}

/** The layouts that go across: columns of cards, with no headings. */
function sideways(groups: readonly Shown[], grid: Grid, { size, at }: { size: Size; at: At }): Arranged {
  const rows = grid.mode === 'columns' ? 1 : fit(grid.rows, size.height, { least: CARD_LEAST.height, gap: 0 });
  const cols = fit(grid.cols, size.width, { least: CARD_LEAST.width, gap: 1 });
  const columns = chunks(
    groups.flatMap((group) => group.items),
    rows,
  );
  if (!columns.length) return NOTHING_PLACED;
  const wanted = columns.findIndex((column) => column.some((item) => item.key === at.front));
  const near = wanted < 0 ? at.offset : clamp(at.offset, wanted - cols + 1, wanted);
  const from = clamp(near, 0, Math.max(0, columns.length - cols));
  const width = Math.floor((size.width - (cols - 1)) / cols);
  const height = Math.floor(size.height / rows);
  const cells = columns.slice(from, from + cols).flatMap((column, col) => column.map((item, row) => ({ item, x: col * (width + 1), y: row * height, width, height })));
  const matrix = Array.from({ length: rows }, (_, row) => columns.flatMap((column) => column.slice(row, row + 1)));
  const previous = topOf(columns, from - cols);
  return { cells, headings: [], page: 0, pages: 1, offset: from, matrix, next: topOf(columns, from + cols), previous, back: previous };
}

/** Nothing is placed in a room not measured yet. */
export function arrange(groups: readonly Shown[], grid: Grid, { size, at }: { size: Size; at: At }): Arranged {
  if (size.width <= 0 || size.height <= 0) return NOTHING_PLACED;
  const across = grid.mode === 'grid-across' || grid.mode === 'columns';
  return (across ? sideways : downwards)(groups, grid, { size, at });
}

export type Side = 'left' | 'right' | 'up' | 'down';

const STEPS: Readonly<Record<Side, { line: number; col: number }>> = { left: { line: 0, col: -1 }, right: { line: 0, col: 1 }, up: { line: -1, col: 0 }, down: { line: 1, col: 0 } };

/** The line and the column of an item; null when it is in no line. */
function spotOf(matrix: Arranged['matrix'], key: string | null): { line: number; col: number } | null {
  for (const [line, items] of matrix.entries()) {
    const col = items.findIndex((item) => item.key === key);
    if (col >= 0) return { line, col };
  }
  return null;
}

/** The item a step from a spot: along its line, or in the line above or under at that column or the last there is. */
function stepped(matrix: Arranged['matrix'], { line, col }: { line: number; col: number }, side: Side): string | undefined {
  const step = STEPS[side];
  const items = matrix[line + step.line] ?? [];
  const to = step.line ? Math.min(col, items.length - 1) : col + step.col;
  return items[to]?.key;
}

/** The item that way from one. Past the end of a line, the fitted grid turns the page. */
export function neighbor(arranged: Arranged, key: string | null, side: Side): string | null {
  const spot = spotOf(arranged.matrix, key);
  if (!spot) return arranged.cells[0]?.item.key ?? null;
  const found = stepped(arranged.matrix, spot, side);
  if (found !== undefined) return found;
  // Only a grid of pages turns: one that scrolls ends at its edge.
  if (STEPS[side].line || arranged.pages < 2) return null;
  return STEPS[side].col > 0 ? arranged.next : arranged.back;
}
