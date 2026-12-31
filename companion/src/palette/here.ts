// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The commands of the screen in front: what it does (an open file, the project's files), by name. A screen registers them
// while it is in front; the palette reads them as it opens, so they are as the screen is then.
import { NavigationContext } from 'expo-router/react-navigation';
import { useContext, useEffect, useRef } from 'react';

import type { PaletteCommand } from './command';

const screens = new Set<() => PaletteCommand[]>();

/** The commands of the screens in front, as they are now. */
export const commandsHere = (): PaletteCommand[] => [...screens].flatMap((commands) => commands());

export function usePaletteHere(commands: () => PaletteCommand[]): void {
  const latest = useRef(commands);
  // None where there is no navigator (a window of its own): that screen is always the one in front.
  const navigation = useContext(NavigationContext);
  useEffect(() => {
    latest.current = commands;
  });
  useEffect(() => {
    // A screen under another, and a tab out of sight, stay mounted and offer nothing.
    const read = () => (navigation?.isFocused() === false ? [] : latest.current());
    screens.add(read);
    return () => {
      screens.delete(read);
    };
  }, [navigation]);
}
