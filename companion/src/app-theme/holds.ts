// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect } from 'react';
import { create } from 'zustand';

// What keeps the app from restarting by itself, to change its theme.

export const useReloadHolds = create<{ count: number }>(() => ({ count: 0 }));

/** The app does not restart by itself until the function it returns is called, once. */
export function holdReload(): () => void {
  useReloadHolds.setState((state) => ({ count: state.count + 1 }));
  return () => useReloadHolds.setState((state) => ({ count: state.count - 1 }));
}

/** While `held` (unsaved text, a window of its own), the app does not restart by itself. */
export function useReloadHold(held: boolean) {
  useEffect(() => (held ? holdReload() : undefined), [held]);
}
