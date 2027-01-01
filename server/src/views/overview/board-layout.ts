// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where each panel goes, in columns and lines: as the board was composed in Edit (12 columns, the ones under come up),
// in two columns where the terminal has no room for that, or one under the other. A row of the layout is two lines.
import { byPlace, COLUMNS, stack } from '@axiboard/shared/overview/layout';
import { inTwoColumns, type OverviewShape } from '@axiboard/shared/overview/phone-layout';
import type { Placed } from '@axiboard/shared/overview/types';
import type { Entry } from './entries';
import type { Panel } from './panel-model';

const GRID_FROM = 108;
const TWO_FROM = 72;
const ROW_LINES = 2;

/** A panel with its place in the layout, under the id of its widget. */
export interface Card extends Placed {
  readonly panel: Panel;
}

export interface Spot {
  readonly panel: Panel;
  readonly left: number;
  readonly top: number;
  readonly width: number;
  readonly height: number;
}

export function shapeFor(columns: number): OverviewShape {
  if (columns >= GRID_FROM) return 'grid';
  return columns >= TWO_FROM ? 'two' : 'one';
}

const tall = (entry: Entry): number => (entry.detail ? 2 : 1);
const linesOf = (entries: readonly Entry[]): number => entries.reduce((sum, entry) => sum + tall(entry), 0);

/** What a panel takes with its frame, and at most where its place says so. */
const heightOf = ({ entries }: Panel): number => linesOf(entries) + 2;
const heldTo = (panel: Panel, rows: number): number => Math.min(heightOf(panel), rows * ROW_LINES);

function inGrid(cards: readonly Card[], columns: number): Spot[] {
  const at = (column: number): number => Math.floor((column * columns) / COLUMNS);
  const stacked = stack(cards.map((card) => ({ ...card, h: heldTo(card.panel, card.h) })));
  return cards.flatMap(({ panel }) => stacked.filter((one) => one.id === panel.id).map(({ x, y, w, h }) => ({ panel, left: at(x), top: y, width: at(x + w) - at(x), height: h })));
}

/** Two in a row are as high as the higher of them; one that is wide, or alone, takes the row. */
function inTwo(cards: readonly Card[], columns: number): Spot[] {
  const half = Math.floor(columns / 2);
  const cells = inTwoColumns(cards);
  const spots: Spot[] = [];
  let top = 0;
  let low = 0;
  let second = false;
  for (const { id, wide, h } of cells) {
    for (const card of cards.filter((one) => one.panel.id === id)) {
      const height = heldTo(card.panel, h);
      spots.push({ panel: card.panel, left: second ? half : 0, top, width: wide ? columns : half, height });
      low = Math.max(low, top + height);
    }
    second = !wide && !second;
    if (!second) top = low;
  }
  return spots;
}

function inOne(cards: readonly Card[], columns: number): Spot[] {
  let top = 0;
  return cards.map(({ panel }) => {
    const spot = { panel, left: 0, top, width: columns, height: heightOf(panel) };
    top += spot.height;
    return spot;
  });
}

const OF_SHAPE: Readonly<Record<OverviewShape, (cards: readonly Card[], columns: number) => Spot[]>> = { grid: inGrid, two: inTwo, one: inOne };

/** `cards` in reading order. */
export const spotsOf = (cards: readonly Card[], columns: number): Spot[] => OF_SHAPE[shapeFor(columns)](cards.toSorted(byPlace), columns);

/** The entries that fit in the lines of a panel, the selected one among them, and how many do not. */
export function fitEntries(entries: readonly Entry[], selected: string | null | undefined, lines: number): readonly Entry[] {
  if (linesOf(entries) <= lines) return entries;
  const room = lines - 1;
  const at = Math.max(
    0,
    entries.findIndex((entry) => entry.key === selected),
  );
  let start = 0;
  while (start < at && linesOf(entries.slice(start, at + 1)) > room) start += 1;
  let used = 0;
  const shown = entries.slice(start).filter((entry, index) => {
    used += tall(entry);
    return used <= room || index === 0;
  });
  return [...shown, { key: 'more', text: `+${entries.length - shown.length} more`, tone: 'muted' }];
}
