// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A function that may run often, run at most once in a time. The time is measured by the monotonic clock: the system
// clock can be set back (by the user, or by a time sync), and a wait computed from it would last until it caught up.

/**
 * Calls `run` at most once in `ms`: a call that comes after a quiet time runs at once, and the calls that come while
 * the time lasts are one more run, when it is over (so the last change is always seen).
 */
export function throttled(run: () => void, ms: number): () => void {
  let last = -Infinity;
  let timer: ReturnType<typeof setTimeout> | null = null;
  const go = (): void => {
    timer = null;
    last = performance.now();
    run();
  };
  return () => {
    if (timer) return;
    const wait = last + ms - performance.now();
    if (wait <= 0) go();
    else timer = setTimeout(go, wait);
  };
}
