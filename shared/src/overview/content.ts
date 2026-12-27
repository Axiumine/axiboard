// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// content.ts — which rows and texts of a widget's content are shown, whatever draws them; its figures are in figures.ts.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CardFit, Fit } from './fit';
import type { Bar, Body, Row } from './types';

type RowsBody = Extract<Body, { kind: 'rows' }>;

const isTall = ({ detail, buttons, lines }: Row): boolean => !!detail && (!!buttons?.length || lines !== undefined);

/** Its detail goes under the text only where no row goes out of sight for it. */
const mayBeShort = (row: Row): boolean => !isTall(row) || (row.lines === 1 && !row.buttons?.length);

/** The letters a line of a detail has room for in the least wide card; with a larger text it ends sooner, cut. */
const LETTERS = 38;

/** The lines the detail of a tall row has, when it may take `most`: a text that needs fewer leaves some room. */
function linesOf({ detail = '', lines = 1 }: Row, most: number): number {
  const needed = detail.split('\n').reduce((sum, line) => sum + Math.max(1, Math.ceil(line.length / LETTERS)), 0);
  return Math.min(lines, most, needed);
}

/** All that a row says: a narrow card leaves some of it out, and a long text is cut. */
const allOf = ({ text, state, detail, meta }: Row): string => [text, state, detail, meta].filter(Boolean).join(' · ');

/** What stands around the rows, the first to give way last in the list. */
function partsOf({ addTodo, heading, figures }: RowsBody): ('field' | 'line' | 'figures')[] {
  return [addTodo ? ('field' as const) : null, heading ? ('line' as const) : null, figures ? ('figures' as const) : null].filter((part) => part !== null);
}

/** The line that says there are no rows. */
const NONE = 20;

/** The least the rows need under figures that stay: one and the line that counts the others, or all of them when that is less. */
const leastRows = (fit: CardFit, rows: readonly Row[]): number => Math.min(fit.least, rows.length * fit.heights.row);

/**
 * What stands around the rows, and the room left for them. Where there are none nothing gives way: the field for a new todo
 * is all that can be done there, and the words that say there are none are left out when they do not fit. A `room` of null
 * leaves the rows out: the figures stay in their place.
 */
function roomIn(fit: CardFit, body: RowsBody, height: number): { room: number | null; parts: readonly ('field' | 'line' | 'figures')[]; none: string | undefined } {
  const parts = partsOf(body);
  const room = height - parts.reduce((sum, part) => sum + fit.heights[part], 0);
  if (body.keepsFigures) return { room: room < leastRows(fit, body.rows) ? null : room, parts, none: undefined };
  if (body.rows.length || !body.none) return { ...fit.roomForRows(height, parts), none: undefined };
  return { room, parts, none: room >= NONE ? body.none : undefined };
}

/** Ticked, or said to be done where nothing can be ticked: “done”, or “4/4 done” of a phase. */
const isDone = ({ check, state = '' }: Row): boolean => check?.done ?? /(^|\d )done$/.test(state);

const headingsIn = (rows: readonly Row[]): number => rows.filter(({ isHeading }) => isHeading).length;

/** What was placed without a heading that has nothing under it, and with the headings out of what is counted. */
function withoutHeadings({ from, count, more }: Fit, rows: readonly Row[]): Fit {
  const shown = rows.slice(from, from + count);
  const kept = more > 0 ? shown.slice(0, shown.findLastIndex(({ isHeading }) => !isHeading) + 1) : shown;
  return { from, count: kept.length, more: more - (headingsIn(rows) - headingsIn(shown)) };
}

type Placed = Fit & {
  /** Each row takes one line, those that could take two as well: the card is too low for them. */
  allShort: boolean;
  /** How many lines a detail may take (linesOf). */
  lines: number;
};

interface RowsRoom {
  room: number | null;
  total: number;
  heightOf: (row: Row) => number;
}

/**
 * The rows that fit in `room`, with the height `heightOf` gives each when its detail takes one line. A detail has more lines
 * when no row goes out of sight for it. `total` is without the headings.
 */
function placeIn(fit: CardFit, rows: readonly Row[], { room, total, heightOf }: RowsRoom & { room: number }): Placed {
  const firstOpen = rows.findIndex((row) => !isDone(row));
  const counts = { total: total + headingsIn(rows), done: Math.max(0, firstOpen) };
  const placeWith = (lines: number): Fit =>
    withoutHeadings(
      fit.fitRows(
        room,
        rows.map((row) => heightOf(row) + (linesOf(row, lines) - 1) * fit.heights.under),
        counts,
      ),
      rows,
    );
  const short = fit.fitRows(
    room,
    rows.map(() => fit.heights.row),
    counts,
  );
  const placed = placeWith(1);
  let lines = Math.max(1, ...rows.map((row) => row.lines ?? 1));
  while (lines > 1 && placeWith(lines).count < placed.count) lines -= 1;
  const isBetterShort = placed.count < short.count && rows.every(mayBeShort);
  if (placed.count && !isBetterShort) return { ...placed, allShort: false, lines };
  // Where only a heading fits, the first row under it takes its place.
  const from = short.count === 1 && short.more > 0 && rows[short.from]?.isHeading ? short.from + 1 : short.from;
  return { ...withoutHeadings({ ...short, from }, rows), allShort: true, lines: 1 };
}

/** Without a room there are no rows, nor their count. */
const placeRows = (fit: CardFit, rows: readonly Row[], { room, ...rest }: RowsRoom): Placed => (room === null ? { from: 0, count: 0, more: 0, allShort: true, lines: 1 } : placeIn(fit, rows, { room, ...rest }));

/** “+3 more”; when no row has room beside it, only how many there are to see. */
function moreText({ more, shown, isLeast }: { more: number; shown: number; isLeast: boolean }): string {
  const count = more.toLocaleString('en-US');
  const [beside, alone] = isLeast ? [`At least ${count} more`, `${count}+ to see`] : [`+${count} more`, `${count} to see`];
  return shown ? beside : alone;
}

/** How much of its track a bar takes, in whole percents. */
const percentOf = (share: number): `${number}%` => `${Math.round(Math.min(1, Math.max(0, share || 0)) * 100)}%`;

const heightOf = ({ share, second }: Bar): number => Math.max(share, second?.share ?? 0);

/** The columns whose text is in sight, the tallest and the last: there is no room for all. */
function columnsWithText(bars: readonly Bar[]): ReadonlySet<number> {
  const tallest = Math.max(...bars.map(heightOf));
  return new Set([bars.findIndex((bar) => heightOf(bar) === tallest), bars.length - 1]);
}

/** The letters that fit over one of two columns that stand side by side. */
const OVER_ONE = 3;

/** Two columns for each label, with texts that do not fit over them, such as amounts: they go out to the sides, and in a narrow card there is no room for them. */
const hasWideTexts = (bars: readonly Bar[]): boolean => bars.some(({ text, second }) => !!second && Math.max(text.length, second.text.length) > OVER_ONE);

/** All that a bar says. */
const barText = ({ label, text, title }: Bar): string => title ?? `${label}: ${text}`;

export type { RowsBody };
export { allOf, barText, columnsWithText, hasWideTexts, isTall, leastRows, linesOf, moreText, percentOf, placeRows, roomIn };
