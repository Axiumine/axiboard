// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the map is under the window: moved and enlarged, and which cards are in it.
import { CARD_WIDTH } from '../../../../shared/src/session-map/layout';
import type { MapLayout, PlacedCard, PlacedLine } from '../../../../shared/src/session-map/layout';

/** The map's corner in the window, and how large it is. */
export interface MapView {
  x: number;
  y: number;
  zoom: number;
}

export interface Size {
  width: number;
  height: number;
}

const MARGIN = 24;
/** Smaller than this the cards cannot be read: what does not fit is reached by moving the map. */
const SMALLEST_FIT = 0.82;
const ZOOMS: readonly [number, number] = [0.25, 1.8];
/** How much is drawn past the edges, so that a map that moves has its cards already. */
const AROUND = 300;

/** All of the map in the window, or with filters what they leave lit. */
export function fitted({ cards, width, height }: MapLayout, size: Size): MapView {
  const lit = cards.filter(({ seen }) => !seen.isDimmed && !seen.isVeiled);
  const isFiltered = lit.length > 0 && lit.length < cards.length;
  const top = isFiltered ? Math.max(0, Math.min(...lit.map(({ y }) => y)) - 60) : 0;
  const bottom = isFiltered ? Math.max(...lit.map(({ y, height: tall }) => y + tall)) : height;
  const zoom = Math.max(SMALLEST_FIT, Math.min(1, (size.width - 2 * MARGIN) / width, (size.height - 2 * MARGIN) / (bottom - top)));
  return { zoom, x: Math.max(MARGIN, (size.width - width * zoom) / 2), y: MARGIN - top * zoom };
}

/** Larger or smaller around a point of the window, which stays where it is. */
export function zoomed(view: MapView, by: number, at: { x: number; y: number }): MapView {
  const zoom = Math.max(ZOOMS[0], Math.min(ZOOMS[1], view.zoom * by));
  const share = zoom / view.zoom;
  return { zoom, x: at.x - (at.x - view.x) * share, y: at.y - (at.y - view.y) * share };
}

/** Moved as little as it takes for the card to be all in the window. */
export function broughtIn(view: MapView, { x, y, height }: PlacedCard, size: Size): MapView {
  const along = (moved: number, from: number, long: number, room: number): number => {
    if (moved + from < MARGIN) return MARGIN - from;
    return moved + from + long > room - MARGIN ? Math.max(MARGIN, room - MARGIN - long) - from : moved;
  };
  const { zoom } = view;
  return { zoom, x: along(view.x, x * zoom, CARD_WIDTH * zoom, size.width), y: along(view.y, y * zoom, height * zoom, size.height) };
}

/** What of the map is in the window, and a little around it. */
export function inSight({ cards, lines }: Pick<MapLayout, 'cards' | 'lines'>, { x, y, zoom }: MapView, size: Size): { cards: PlacedCard[]; lines: PlacedLine[] } {
  const [left, top] = [(-x - AROUND) / zoom, (-y - AROUND) / zoom];
  const [right, bottom] = [(size.width - x + AROUND) / zoom, (size.height - y + AROUND) / zoom];
  const isIn = (x1: number, x2: number, y1: number, y2: number): boolean => x2 > left && x1 < right && y2 > top && y1 < bottom;
  return {
    cards: cards.filter((card) => isIn(card.x, card.x + CARD_WIDTH, card.y, card.y + card.height)),
    lines: lines.filter(({ x1, x2, y1, y2 }) => isIn(Math.min(x1, x2), Math.max(x1, x2), Math.min(y1, y2), Math.max(y1, y2))),
  };
}
