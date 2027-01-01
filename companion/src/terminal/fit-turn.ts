// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';

// "Fit to phone" across a turn of the phone. A turn can build the page again (AppStack changes its stack), and the switch
// is the view's own: the view that goes leaves it, for a moment, to the next one of the same session. Nobody takes it
// when the session was left, so it is off at the next visit.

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
