// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useCallback, useEffect, useRef, useState } from 'react';

/** How long the tooltip stays once the mouse has left: the time to move from the bar onto it. */
export const LINGER_MS = 200;

/** Where the tooltip starts: at the part it is about, whole inside a window `area` wide. */
export function tipLeft(left: number, width: number, area: number): number {
  const EDGE = 8;
  return Math.max(EDGE, Math.min(left, area - width - EDGE));
}

/**
 * The tooltip of the status bar: which `part` it is about, or null. It comes with the mouse over the part (`show`), stays while
 * the mouse is on it too (`keep`), and goes a moment after the mouse left both (`leave`), or at once (`close`).
 */
export function useBarTip<Part extends string>() {
  const [part, setPart] = useState<Part | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const keep = useCallback(() => clearTimeout(timer.current), []);
  const show = useCallback((next: Part) => {
    clearTimeout(timer.current);
    setPart(next);
  }, []);
  const close = useCallback(() => {
    clearTimeout(timer.current);
    setPart(null);
  }, []);
  const leave = useCallback(() => {
    clearTimeout(timer.current);
    timer.current = setTimeout(() => setPart(null), LINGER_MS);
  }, []);
  useEffect(() => () => clearTimeout(timer.current), []);
  return { part, show, keep, leave, close };
}
