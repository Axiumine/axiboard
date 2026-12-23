// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// content.ts — which rows, figures and texts of a widget's content are shown, whatever draws them.
//
// Shared with the phone app (@axiboard/shared): no DOM, no Node.
import type { CardFit, Fit } from './fit';
import type { Bar, Body, Figure, Row } from './types';

type RowsBody = Extract<Body, { kind: 'rows' }>;

const isTall = ({ detail, buttons }: Row): boolean => !!detail && !!buttons?.length;

/** All that a row says: a narrow card leaves some of it out, and a long text is cut. */
const allOf = ({ text, state, detail, meta }: Row): string => [text, state, detail, meta].filter(Boolean).join(' · ');

/** What stands around the rows, the first to give way last in the list. */
function partsOf({ addTodo, heading, figures }: RowsBody): ('field' | 'line' | 'figures')[] {
  return [addTodo ? 'field' as const : null, heading ? 'line' as const : null, figures ? 'figures' as const : null].filter((part) => part !== null);
}

/** Ticked, or said to be done where nothing can be ticked. */
const isDone = ({ check, state }: Row): boolean => check?.done ?? state === 'done';

/**
 * The rows that fit in `room`, with the height `heightOf` gives each; in a card too low for the first of two lines, each of
 * them takes one.
 */
function placeRows(fit: CardFit, rows: readonly Row[], { room, total, heightOf }: { room: number; total: number; heightOf: (row: Row) => number }): Fit & { allShort: boolean } {
  const firstOpen = rows.findIndex((row) => !isDone(row));
  const counts = { total, done: Math.max(0, firstOpen) };
  const placed = fit.fitRows(room, rows.map(heightOf), counts);
  return placed.count ? { ...placed, allShort: false } : { ...fit.fitRows(room, rows.map(() => fit.heights.row), counts), allShort: true };
}

/** “+3 more”; when no row has room beside it, only how many there are to see. */
function moreText({ more, shown, isLeast }: { more: number; shown: number; isLeast: boolean }): string {
  const count = more.toLocaleString('en-US');
  const [beside, alone] = isLeast ? [`At least ${count} more`, `${count}+ to see`] : [`+${count} more`, `${count} to see`];
  return shown ? beside : alone;
}

const wordsOf = ({ value, label }: Figure): string => `${value} ${label}`;

/** A value longer than this is written smaller: it is cut only where that is not enough. */
const LONG = 7;
const isLong = ({ value }: Figure): boolean => value.length > LONG;

/** The figures that have a place; when some have none, the last place is for their count. */
function placeFigures(figures: readonly Figure[], places: number): { shown: readonly Figure[]; rest: readonly Figure[] } {
  const shown = figures.length > places ? figures.slice(0, places - 1) : figures;
  return { shown, rest: figures.slice(shown.length) };
}

/** How much of its track a bar takes, in whole percents. */
const percentOf = (share: number): `${number}%` => `${Math.round(Math.min(1, Math.max(0, share || 0)) * 100)}%`;

/** The columns whose text is in sight, the tallest and the last: there is no room for all. */
function columnsWithText(bars: readonly Bar[]): ReadonlySet<number> {
  const tallest = Math.max(...bars.map(({ share }) => share));
  return new Set([bars.findIndex(({ share }) => share === tallest), bars.length - 1]);
}

export type { RowsBody };
export { allOf, columnsWithText, isLong, isTall, moreText, partsOf, percentOf, placeFigures, placeRows, wordsOf };
