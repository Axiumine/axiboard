// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The screen the user last touched, and when: what a screen on the left opens
// replaces the one on the right (AppStack). Only a recent touch counts, so a
// screen opened later by itself (after a session starts, say) is not taken for one.

let touched: { key: string; at: number } | null = null;
const TOUCH_COUNTS_MS = 2000;

export function noteTouch(key: string): void {
  touched = { key, at: Date.now() };
}

export function lastTouched(): string | null {
  return touched && Date.now() - touched.at < TOUCH_COUNTS_MS ? touched.key : null;
}

/** For what is opened only after a question: the function it returns makes the touch of now count as if it came then. */
export function keepTouch(): () => void {
  const key = lastTouched();
  return () => {
    if (key !== null) noteTouch(key);
  };
}
