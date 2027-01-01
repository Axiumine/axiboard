// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState } from 'react';

import { DEFAULT_FONT_SIZE, MAX_FONT_SIZE, MIN_FONT_SIZE } from './defaults';

// "Fit to phone" and the text's size across a turn of the phone. A turn can build the page again (AppStack changes its
// stack), and both are the view's own: the view that goes leaves them, for a moment, to the next one of the same
// session. Nobody takes them when the session was left, so the switch is off and the size the usual one at the next
// visit.

/** Far more than building the page takes, less than leaving a session and opening it again. */
const TURN_MS = 1000;
const left = new Map<string, ReturnType<typeof setTimeout>>();

export function leaveFit(sessionId: string): void {
  clearTimeout(left.get(sessionId));
  left.set(
    sessionId,
    setTimeout(() => left.delete(sessionId), TURN_MS),
  );
}

/** True, once, when a view of this session left its switch on a moment ago. */
export function takeFit(sessionId: string): boolean {
  clearTimeout(left.get(sessionId));
  return left.delete(sessionId);
}

/**
 * Turns the switch on again with `restore` when the view before this one left it on, and leaves it on the way out:
 * `fitted` is the id of the session while the switch is on, null while it is off. A view that shows no switch (a card,
 * one out of sight) has a null `restore`, and takes nothing from the one that does. Both keep their identity.
 */
export function useFitAfterTurn(sessionId: string, fitted: () => string | null, restore: (() => void) | null): void {
  useEffect(() => {
    if (restore && takeFit(sessionId)) restore();
    return () => {
      const id = fitted();
      if (id) leaveFit(id);
    };
  }, [sessionId, fitted, restore]);
}

// The size of each session shown with a text other than the usual one, and what forgets it once no view shows it.
const sizes = new Map<string, number>();
const forgets = new Map<string, ReturnType<typeof setTimeout>>();

function leaveSize(sessionId: string, size: number): void {
  if (size !== DEFAULT_FONT_SIZE) sizes.set(sessionId, size);
  clearTimeout(forgets.get(sessionId));
  forgets.set(
    sessionId,
    setTimeout(() => sizes.delete(sessionId), TURN_MS),
  );
}

/**
 * The size of a terminal's text, and what A- and A+ do with it: `run` writes it to the page. A view starts at the
 * size the one before it had; a card works out its own. `run` keeps its identity.
 */
export function useTextSize(sessionId: string, run: (js: string) => void, card: boolean): [number, (delta: number) => void] {
  // Read as the view is built: the one it replaces may go only after.
  const [size, setSize] = useState(() => (card ? undefined : sizes.get(sessionId)) ?? DEFAULT_FONT_SIZE);
  const latest = useRef(size);
  // Before the page measures itself for Fit, or the computer gets the grid of another size.
  useEffect(() => {
    if (latest.current !== DEFAULT_FONT_SIZE) run(`ax.fontSize(${latest.current})`);
  }, [run]);
  useEffect(() => {
    if (card) return undefined;
    clearTimeout(forgets.get(sessionId));
    return () => leaveSize(sessionId, latest.current);
  }, [sessionId, card]);
  const step = useCallback(
    (delta: number) => {
      const next = Math.min(MAX_FONT_SIZE, Math.max(MIN_FONT_SIZE, latest.current + delta));
      latest.current = next;
      setSize(next);
      sizes.set(sessionId, next);
      run(`ax.fontSize(${next})`);
    },
    [sessionId, run],
  );
  return [size, step];
}
