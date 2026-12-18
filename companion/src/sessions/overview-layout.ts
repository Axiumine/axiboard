// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How the Session Overview page lays out its cards on a wide screen: how many
// fit in a row, which live terminals are attached, how small a card draws its
// terminal. The desktop's page does the same with its Layout choices; here it is
// one layout, a grid that scrolls down, with the cards' own size.

/** The narrowest a card is drawn. */
export const CARD_MIN_WIDTH = 380;
export const CARD_GAP = 12;
/** A card's height: its header, its terminal, its footer. */
export const CARD_HEIGHT = 320;
/** Most terminals attached at once: each is a page of its own and a stream from the computer. */
export const LIVE_LIMIT = 6;
/** The smallest text a card's terminal is drawn in. */
export const CARD_MIN_FONT = 6;
/** What a monospace character is wide, in em. */
const CHARACTER_WIDTH = 0.6;

/** How many cards a row of `width` holds: at least one. */
export function columnsFor(width: number, minWidth: number = CARD_MIN_WIDTH, gap: number = CARD_GAP): number {
  if (!(width > 0)) return 1;
  return Math.max(1, Math.floor((width + gap) / (minWidth + gap)));
}

/** One card's width in a row of `columns`, the gaps taken out. */
export function cardWidth(width: number, columns: number, gap: number = CARD_GAP): number {
  if (!(width > 0) || columns < 1) return 0;
  return Math.floor((width - gap * (columns - 1)) / columns);
}

/** `items` cut into rows of `columns`. */
export function rowsOf<T>(items: readonly T[], columns: number): T[][] {
  const size = Math.max(1, Math.floor(columns));
  const rows: T[][] = [];
  for (let i = 0; i < items.length; i += size) rows.push(items.slice(i, i + size));
  return rows;
}

/** The live cards that show their terminal: the ones on screen, in page order, as many as the limit allows. */
export function attachedIds(order: readonly string[], inView: ReadonlySet<string>, limit: number = LIVE_LIMIT): Set<string> {
  const attached = new Set<string>();
  for (const id of order) {
    if (attached.size >= limit) break;
    if (inView.has(id)) attached.add(id);
  }
  return attached;
}

/**
 * The text size that draws a terminal of `cols` columns inside `width`: no
 * larger than `max`, no smaller than `min`. Before either is known, `max`.
 */
export function cardFontSize(width: number, cols: number, max: number, min: number = CARD_MIN_FONT): number {
  if (!(width > 0) || !(cols > 0)) return max;
  return Math.max(min, Math.min(max, Math.floor(width / (cols * CHARACTER_WIDTH))));
}
