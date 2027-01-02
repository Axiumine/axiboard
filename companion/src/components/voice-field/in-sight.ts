// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
import { NavigationContext } from 'expo-router/react-navigation';
import { createContext, useCallback, useContext, useSyncExternalStore } from 'react';

/** Whether what is in it can be seen: a part of a screen that stays mounted while it is hidden says so, and the microphone of a field in it closes then. */
export const InSight = createContext(true);

/** Whether a field can be seen: no part around it is hidden, and its screen is in front. A field can be outside every screen too, in the palette or in a window of its own. */
export function useInSight(): boolean {
  const isShown = useContext(InSight);
  const navigation = useContext(NavigationContext);
  const watch = useCallback(
    (changed: () => void) => {
      const stops = [navigation?.addListener('focus', changed), navigation?.addListener('blur', changed)];
      return () => {
        for (const stop of stops) stop?.();
      };
    },
    [navigation],
  );
  const isInFront = useSyncExternalStore(watch, () => navigation?.isFocused() ?? true);
  return isShown && isInFront;
}
