// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The history of a terminal as lines of text: a line the terminal wrapped over rows is one line, as the desktop's find
// and links read it. Rows are counted from the top of the history, and characters of a line from its start.
import type { CommandId } from '../../ui/commands';
import type { TerminalScreen } from '../../ui/terminal-screen';

export interface Line {
  /** Its first row. */
  readonly row: number;
  /** The text of each row it takes. */
  readonly parts: readonly string[];
  readonly text: string;
}

/** Characters of a line, `end` not taken. */
export interface Span {
  readonly start: number;
  readonly end: number;
}

export type Motion = 'line-up' | 'line-down' | 'page-up' | 'page-down' | 'top' | 'bottom';

/** The commands that scroll a terminal's history, and what each does. */
export const MOTIONS: readonly [CommandId, Motion][] = [
  ['scroll-line-up', 'line-up'],
  ['scroll-line-down', 'line-down'],
  ['scroll-page-up', 'page-up'],
  ['scroll-page-down', 'page-down'],
  ['scroll-top', 'top'],
  ['scroll-bottom', 'bottom'],
];

/** The keys that scroll it while no program takes them. */
export const SCROLL_KEYS: readonly { key: string; label: string; motion: Motion }[] = [
  { key: 'up', label: 'line', motion: 'line-up' },
  { key: 'down', label: 'line', motion: 'line-down' },
  { key: 'pageup', label: 'page', motion: 'page-up' },
  { key: 'pagedown', label: 'page', motion: 'page-down' },
  { key: '[', label: 'page', motion: 'page-up' },
  { key: ']', label: 'page', motion: 'page-down' },
  { key: 'home', label: 'top', motion: 'top' },
  { key: 'end', label: 'bottom', motion: 'bottom' },
];

/** How far up a line may start and still be read with the rows on screen, as the desktop reads links. */
const ABOVE = 16;

/** As many rows back as the desktop's terminal keeps: reading more would hold up the whole program at each key. */
export const MOST_ROWS = 10_000;

/** The first row on screen. */
export function topOf(screen: TerminalScreen): number {
  const { offset, total, visible } = screen.position();
  return total - visible - offset;
}

/** Scrolls so that `row` is the first on screen, as far as the history goes. */
export function showFrom(screen: TerminalScreen, row: number): void {
  const { total, visible } = screen.position();
  const top = Math.max(0, Math.min(total - visible, row));
  screen.scrollBy(top - topOf(screen));
}

/** Scrolls to a row that is out of sight: to the middle of the screen. */
export function reveal(screen: TerminalScreen, row: number): void {
  const top = topOf(screen);
  const { visible } = screen.position();
  if (row < top || row >= top + visible) showFrom(screen, row - Math.floor(visible / 2));
}

/** One scroll by a key, a page being one row less than the screen. Answers how far up it then is. */
export function scroll(screen: TerminalScreen, motion: Motion): number {
  const { total, visible } = screen.position();
  const page = Math.max(1, visible - 1);
  const by: Readonly<Record<Motion, number>> = { 'line-up': -1, 'line-down': 1, 'page-up': -page, 'page-down': page, top: -total, bottom: total };
  screen.scrollBy(by[motion]);
  return screen.position().offset;
}

/** Where a row is on screen, after scrolling to it with the row below it in sight too. */
function yOf(screen: TerminalScreen, row: number): number {
  const { visible } = screen.position();
  const y = row - topOf(screen);
  if (y < 0 || y > visible - 2) showFrom(screen, row);
  return row - topOf(screen);
}

interface Row {
  readonly text: string;
  /** With the row below, when the two are one line; else null. */
  readonly both: string | null;
}

function readRow(screen: TerminalScreen, row: number): Row {
  const y = yOf(screen, row);
  const x = screen.cols() - 1;
  const text = screen.read({ x: 0, y }, { x, y });
  const both = row + 1 < screen.position().total ? screen.read({ x: 0, y }, { x, y: y + 1 }) : '\n';
  return { text, both: both.includes('\n') ? null : both };
}

function joined(rows: readonly Row[], from: number): Line[] {
  const lines: Line[] = [];
  let parts: string[] = [];
  rows.forEach((one, at) => {
    const next = rows[at + 1];
    // Blank rows below read as joined too: a line goes on only where the next row has text.
    const wraps = one.both !== null && next !== undefined && next.text !== '';
    parts.push(wraps ? one.both.slice(0, Math.max(0, one.both.length - next.text.length)) : one.text);
    if (wraps) return;
    lines.push({ row: from + at + 1 - parts.length, parts, text: parts.join('') });
    parts = [];
  });
  return lines;
}

/** The first row a find reads. */
function oldest(screen: TerminalScreen): number {
  const { total, visible } = screen.position();
  return Math.max(0, total - visible - MOST_ROWS);
}

/** The lines of some rows, all of the history that is kept when none are said. What is on screen stays as it was. */
export function readLines(screen: TerminalScreen, from = oldest(screen), to = screen.position().total - 1): Line[] {
  const { offset } = screen.position();
  const rows: Row[] = [];
  for (let row = from; row <= to; row += 1) rows.push(readRow(screen, row));
  screen.scrollBy(screen.position().offset - offset);
  return joined(rows, from);
}

/** The lines with a row on screen. */
export function linesInSight(screen: TerminalScreen): Line[] {
  const top = topOf(screen);
  const { total, visible } = screen.position();
  const lines = readLines(screen, Math.max(0, top - ABOVE), Math.min(total, top + visible) - 1);
  return lines.filter((line) => line.row + line.parts.length > top);
}

/** The row of a character of a line, and its place in the text of that row. */
export function placeOf(line: Line, index: number): { row: number; at: number } {
  let at = index;
  let row = 0;
  for (const part of line.parts.slice(0, -1)) {
    if (at < part.length) break;
    at -= part.length;
    row += 1;
  }
  return { row: line.row + row, at };
}

/** The column where a character of a row on screen is drawn: a wide one takes two, so the text is read to find it. */
function columnOf(screen: TerminalScreen, y: number, at: number): number {
  let low = 0;
  let high = screen.cols() - 1;
  while (low < high) {
    const middle = Math.floor((low + high) / 2);
    if (screen.read({ x: 0, y }, { x: middle, y }).length > at) high = middle;
    else low = middle + 1;
  }
  return low;
}

/** The character of a line drawn in a cell of the screen; -1 where the line has none. */
export function indexAt(screen: TerminalScreen, line: Line, cell: { x: number; y: number }): number {
  const part = topOf(screen) + cell.y - line.row;
  if (part < 0 || part >= line.parts.length) return -1;
  const read = screen.read({ x: 0, y: cell.y }, cell).length;
  if (read === 0 || cell.x > columnOf(screen, cell.y, read - 1) + 1) return -1;
  return line.parts.slice(0, part).join('').length + read - 1;
}

/** Marks characters of a line, as far as they are on screen. */
export function markSpan(screen: TerminalScreen, line: Line, { start, end }: Span): void {
  const top = topOf(screen);
  const { visible } = screen.position();
  const first = placeOf(line, start);
  const last = placeOf(line, end - 1);
  if (last.row < top || first.row >= top + visible) return;
  const from = first.row < top ? { x: 0, y: 0 } : { x: columnOf(screen, first.row - top, first.at), y: first.row - top };
  const to = last.row >= top + visible ? { x: screen.cols() - 1, y: visible - 1 } : { x: columnOf(screen, last.row - top, last.at), y: last.row - top };
  screen.mark(from, to);
}
