// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The saved split layouts of the terminal interface: the desktop's own store (shared/src/tile-layout-store), kept in the
// interface's preferences. A layout holds two sessions or more, and showing any of them shows it.
//
//   const layouts = useLayouts();        // drawn again after each write
//   layouts.layoutOf(sessionId);         // { id, tree } or null
//   layouts.set(layoutId, tree);         // with fewer than two sessions the layout goes
//
// A session that gets another id keeps its pane: the shell sees to it (use-places.ts).
import { createTileStore } from '@axiboard/shared/tile-layout-store';
import type { TileStore } from '@axiboard/shared/tile-layout-types';
import { useContext } from 'react';
import { preference, PreferencesContext, type Preferences } from './preferences';
import { useStore } from './store';

const LAYOUTS = preference<string>('panes.layouts', '', (stored) => (typeof stored === 'string' ? stored : undefined));

export const layoutsIn = (preferences: Preferences): TileStore =>
  createTileStore({
    getItem: () => preferences.get(LAYOUTS),
    setItem: (_key, value) => preferences.set(LAYOUTS, value),
  });

export function useLayouts(): TileStore {
  const preferences = useContext(PreferencesContext);
  useStore(preferences.kept);
  return layoutsIn(preferences);
}
