// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Holds back a yes just after the questions moved.

import { useEffect, useState } from 'react';

const SETTLE_MS = 1000;

/** False for a moment after `layout` changes: what is under the finger may have just got there. */
export function useSettled(layout: string): boolean {
  const [state, setState] = useState({ layout, settled: false });
  // Before anything is drawn, also when the layout is one it was before.
  if (state.layout !== layout) setState({ layout, settled: false });
  useEffect(() => {
    const timer = setTimeout(() => setState({ layout, settled: true }), SETTLE_MS);
    return () => clearTimeout(timer);
  }, [layout]);
  return state.layout === layout && state.settled;
}
