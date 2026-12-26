// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { useIsFocused } from 'expo-router';
import { createContext, useContext } from 'react';

/**
 * Whether a tab is on screen, where focus does not say it: on a Surface Duo
 * open across both screens two tabs show at once (DuoTabs), and the tab in
 * use on the left stays in sight while another screen is open on the right.
 * Null outside DuoTabs.
 */
export const TabShown = createContext<boolean | null>(null);

/** On screen now: DuoTabs says so on a Duo, focus does anywhere else. */
export function useShown(): boolean {
  const shown = useContext(TabShown);
  const focused = useIsFocused();
  return shown ?? focused;
}

/**
 * Whether a screen of the stack is on screen, where focus does not say it: on a Surface Duo open across both screens the
 * one before the last stays in sight on the left (AppStack). Null where one screen shows at a time.
 */
export const ScreenShown = createContext<boolean | null>(null);

/** The screen this is in can be seen now. */
export function useScreenShown(): boolean {
  const shown = useContext(ScreenShown);
  const focused = useIsFocused();
  return shown ?? focused;
}
