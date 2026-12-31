// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// How many rows of the grid each card of the Overview fills. A card is as tall as its content (overview.css), its place
// in the layout at most, so its own height says how many of its rows it needs.
import { useEffect, useRef, useState } from 'react';
import type { RefObject } from 'react';
import { cardFit } from './fit';
import { WIDGET_ATTRIBUTE } from './use-area';

/** The rows a card `height` pixels tall fills: the inverse of CardFit.heightOf. */
function rowsOf(height: number): number {
  const pitch = cardFit.heightOf(2) - cardFit.heightOf(1);
  return 1 + Math.ceil((height - cardFit.heightOf(1)) / pitch);
}

const sameRows = (a: ReadonlyMap<string, number>, b: ReadonlyMap<string, number>): boolean => a.size === b.size && [...a].every(([id, rows]) => b.get(id) === rows);

/** The rows of the cards in `grid` that have a height; a card out of the page keeps what its layout gives it. */
function measured(cards: readonly HTMLElement[]): Map<string, number> {
  return new Map(cards.filter((card) => card.offsetHeight > 0).map((card) => [String(card.getAttribute(WIDGET_ATTRIBUTE)), rowsOf(card.offsetHeight)]));
}

export function useFitRows(): { grid: RefObject<HTMLDivElement | null>; rows: ReadonlyMap<string, number> } {
  const grid = useRef<HTMLDivElement>(null);
  const [rows, setRows] = useState<ReadonlyMap<string, number>>(() => new Map());
  // Watched anew after each draw: cards come and go, and the observer tells at once how tall each one is.
  useEffect(() => {
    const element = grid.current;
    if (!element || typeof ResizeObserver === 'undefined') return undefined;
    const cards = [...element.querySelectorAll<HTMLElement>(`:scope > [${WIDGET_ATTRIBUTE}]`)];
    const observer = new ResizeObserver(() => {
      const next = measured(cards);
      setRows((now) => (sameRows(now, next) ? now : next));
    });
    for (const card of cards) observer.observe(card);
    return () => observer.disconnect();
  });
  return { grid, rows };
}
