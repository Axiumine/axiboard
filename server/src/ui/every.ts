// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A timer for as long as the view is there.
import { useEffect, useRef } from 'react';

/** Calls the latest `tick` every `ms`. */
export function useEvery(ms: number, tick: () => void): void {
  const latest = useRef(tick);
  latest.current = tick;
  useEffect(() => {
    const timer = setInterval(() => latest.current(), ms);
    // It never keeps the program running by itself.
    timer.unref();
    return () => clearInterval(timer);
  }, [ms]);
}
