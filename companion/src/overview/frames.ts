// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import type { WidgetCell } from '@axiboard/shared/overview/cells';
import type { CardFit } from '@axiboard/shared/overview/fit';
import { COLUMNS } from '@axiboard/shared/overview/layout';
import { GAP } from './fit';

// Where each card is drawn, in dp (shared/src/overview/cells.ts says in which shape).

/** `top` and `height` are left out in one column, where a card is as high as its content. */
export type CardFrame = { id: string; h: number; grows: boolean; left: number; width: number; top?: number; height?: number };

/** In two columns the cards of a row are as high as each other, and one alone takes it whole. */
function inTwo(cells: readonly WidgetCell[], width: number, fit: CardFit): CardFrame[] {
  const half = (width - GAP) / 2;
  let top = 0;
  let isSecond = false;
  return cells.map(({ id, h, grows, place }) => {
    const wide = place.shape === 'two' && place.wide;
    const frame = { id, h, grows, left: isSecond ? half + GAP : 0, width: wide ? width : half, top, height: fit.heightOf(h) };
    if (wide || isSecond) top += frame.height + GAP;
    isSecond = !wide && !isSecond;
    return frame;
  });
}

function frameOf({ id, h, grows, place }: WidgetCell, width: number, fit: CardFit): CardFrame {
  if (place.shape !== 'grid') return { id, h, grows, left: 0, width };
  const step = (width + GAP) / COLUMNS;
  return { id, h, grows, left: place.x * step, width: place.w * step - GAP, top: fit.heightOf(place.y) + GAP, height: fit.heightOf(h) };
}

export function framesOf(cells: readonly WidgetCell[], width: number, fit: CardFit): CardFrame[] {
  return cells.some(({ place }) => place.shape === 'two') ? inTwo(cells, width, fit) : cells.map((cell) => frameOf(cell, width, fit));
}

/** The height the cards take together; undefined in one column, where they stand one under the other. */
export function heightOfAll(frames: readonly CardFrame[]): number | undefined {
  const ends = frames.flatMap(({ top, height }) => (top === undefined || height === undefined ? [] : top + height));
  return ends.length ? Math.max(...ends) : undefined;
}
