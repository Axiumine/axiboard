// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The place of the keyboard in the rows of a card. A row can go when it did what it was asked, as a todo that is ticked: the
// focus goes to the row that took its place, and not back to the start of the page.
import { useLayoutEffect, useRef } from 'react';
import type { FocusEvent, RefObject } from 'react';

const ROW = '.ov-w-row';
const canPress = (place: Element): HTMLElement | null => place.querySelector<HTMLElement>('input, button');

const rowsOf = (card: HTMLElement): Element[] => [...card.querySelectorAll(ROW)];

/** What can be pressed in the row at `index` or after it, else in the ones before, the nearest first; else the last button of the head, which opens the tab. */
function nextTo(card: HTMLElement, index: number): HTMLElement | null {
  const rows = rowsOf(card);
  for (const row of [...rows.slice(index), ...rows.slice(0, index).reverse()]) {
    const found = canPress(row);
    if (found) return found;
  }
  return [...card.querySelectorAll<HTMLElement>('.ov-w-head button')].at(-1) ?? null;
}

interface KeptFocus {
  onFocus: (event: FocusEvent<HTMLElement>) => void;
  onBlur: (event: FocusEvent<HTMLElement>) => void;
}

/** What the card hears of the focus in it. */
export function useKeptFocus(card: RefObject<HTMLElement | null>): KeptFocus {
  const focused = useRef<{ element: Element; row: number } | null>(null);
  // After every draw: any of them may take the row away, or move it.
  useLayoutEffect(() => {
    const last = focused.current;
    if (!last || !card.current) return;
    const row = last.element.closest(ROW);
    if (last.element.isConnected && row) {
      last.row = rowsOf(card.current).indexOf(row);
      return;
    }
    focused.current = null;
    // The user is somewhere else by now.
    if (document.activeElement && document.activeElement !== document.body) return;
    nextTo(card.current, last.row)?.focus({ preventScroll: true });
  });
  return {
    onFocus: ({ target, currentTarget }) => {
      const row = target.closest(ROW);
      focused.current = row ? { element: target, row: rowsOf(currentTarget).indexOf(row) } : null;
    },
    // Another window came in front: the focus is still there. A row that is taken away does not say that it lost it.
    onBlur: ({ target }) => {
      if (document.activeElement !== target) focused.current = null;
    },
  };
}
