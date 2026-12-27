// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useEffect, useState } from 'react';
import { AppState } from 'react-native';
import { create } from 'zustand';

import { onDesktopEvent } from '@/store/connection';

// Whether the app is in front, for a live terminal, which detaches when it is
// not. Android's photo and file pickers are apps of their own: opening one
// sends this app to the background, and the terminal would lose "Fit to phone"
// for a picture. So the app counts as in front while a picker of ours is open.

/** The longest a picker keeps the terminal attached. */
export const PICKING_LIMIT_MS = 2 * 60_000;
// A picker answers a moment before the app is said to be in front again.
const BACK_MS = 1000;

const usePicking = create<{ picker: number | null }>(() => ({ picker: null }));
let pickers = 0;

/** Runs a system picker, the app counting as in front until it answers, for two minutes at most. */
export async function whilePicking<T>(pick: () => Promise<T>): Promise<T> {
  const picker = ++pickers;
  const until = Date.now() + PICKING_LIMIT_MS;
  usePicking.setState({ picker });
  const release = () => {
    clearTimeout(limit);
    stopListening();
    if (usePicking.getState().picker === picker) usePicking.setState({ picker: null });
  };
  const limit = setTimeout(release, PICKING_LIMIT_MS);
  // In the background Android stops the timers (unless the app stays connected):
  // what the computer sends counts the time too.
  const stopListening = onDesktopEvent(() => {
    if (Date.now() >= until) release();
  });
  try {
    return await pick();
  } finally {
    setTimeout(release, BACK_MS);
  }
}

/** False while the app is in the background with no picker of ours over it; a passing 'inactive' (iOS) does not count. */
export function useAppActive(): boolean {
  const [active, setActive] = useState(AppState.currentState !== 'background');
  const picking = usePicking((s) => s.picker !== null);
  useEffect(() => {
    const subscription = AppState.addEventListener('change', (state) => {
      if (state === 'active') setActive(true);
      else if (state === 'background') setActive(false);
    });
    return () => subscription.remove();
  }, []);
  return active || picking;
}
