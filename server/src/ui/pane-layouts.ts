// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The saved split layouts of the terminal interface: the desktop's own store (shared/src/tile-layout-store), kept in the
// interface's preferences. A layout holds two sessions or more, and showing any of them shows it.
//
//   const layouts = useLayouts();        // drawn again after each write
//   layouts.layoutOf(sessionId);         // { id, tree } or null
//   layouts.set(layoutId, tree);         // with fewer than two sessions the layout goes
//   layoutFor(layouts, sessionId);       // its layout, or one pane of it with a new id to save it under
//
// A session that gets another id keeps its pane: the shell sees to it (use-places.ts).
import { splitTile } from '@axiboard/shared/tile-layout';
import { createTileStore } from '@axiboard/shared/tile-layout-store';
import type { TileNode, TileStore } from '@axiboard/shared/tile-layout-types';
import { randomUUID } from 'node:crypto';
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

/** The layout that holds the session, else one pane of it, with the id to save it under. */
export function layoutFor(layouts: TileStore, session: string): { id: string; tree: TileNode } {
  return layouts.layoutOf(session) ?? { id: `panes-${randomUUID()}`, tree: { session } };
}

/** Puts `added` beside a session, in its layout or a new one. */
export function splitBeside(layouts: TileStore, { beside, added, direction }: { beside: string; added: string; direction: string }): void {
  const { id, tree } = layoutFor(layouts, beside);
  layouts.set(id, splitTile(tree, beside, added, { direction }));
}
