// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split layouts of this device: kept in its prefs, one set for each computer (and for each session window), with the
// desktop's own store and tree (shared/src/tile-layout*.ts). A layout belongs to its sessions: showing any of them shows it.
import { useMemo } from 'react';
import { create } from 'zustand';

import { useConnection } from '@/store/connection';
import { loadPrefs, savePrefs } from '@/store/prefs';
import { placeTile, pruneTiles, setTileRatio, splitTile, tileHasSession, tileIds, tileNeighbor, tileRects } from '@axiboard/shared/tile-layout';
import { createTileStore } from '@axiboard/shared/tile-layout-store';
import type { TileLayout, TileNode, TileSide, TileStore } from '@axiboard/shared/tile-layout-types';

/** As many panes as live terminals the Session Overview has. */
export const MOST_PANES = 6;

const PREF = 'splitLayouts';
/** Any size: only the proportions say which pane touches which. */
const AREA = { x: 0, y: 0, width: 1600, height: 1000 };

const store: TileStore = createTileStore({
  getItem: () => {
    const saved = loadPrefs()[PREF];
    return typeof saved === 'string' ? saved : null;
  },
  setItem: (_key, value) => savePrefs({ [PREF]: value }),
});

/** Counts the changes, so that the screens read the layouts again; and the pane that fills the split, if one does. */
export const useSplitState = create<{ version: number; zoomed: string | null }>(() => ({ version: 0, zoomed: null }));

const changed = () => useSplitState.setState((s) => ({ version: s.version + 1 }));

export const zoom = (id: string | null) => useSplitState.setState({ zoomed: id });

/** Where layouts are kept for the computer in use; `window` for those of a session's own window. */
export const splitScope = (window?: string, computer = useConnection.getState().desktop?.deviceId): string => `computer:${computer ?? 'demo'}${window ? `:window:${window}` : ''}`;

export const layoutOf = (scope: string, id: string): TileLayout | null => store.layoutOf(id, scope);

/**
 * layoutOf, drawn again when it changes. The layout itself is what is watched: the store is outside React, and a read
 * of it during a render would be remembered with the render.
 */
export function useLayout(scope: string, id: string): TileLayout | null {
  const read = useSplitState(() => JSON.stringify(layoutOf(scope, id)));
  return useMemo(() => JSON.parse(read) as TileLayout | null, [read]);
}

const newLayoutId = () => `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 8)}`;

/**
 * Puts `added` beside `target`: `right`, `down`, or along the longer side of its pane. One that is in the split already
 * moves there. False when the split is full.
 */
export function splitPane(scope: string, target: string, added: string, side: 'right' | 'down' | 'auto' = 'auto'): boolean {
  if (target === added) return false;
  const layout = store.layoutOf(target, scope);
  const tree: TileNode = layout?.tree ?? { session: target };
  const moves = tileHasSession(tree, added);
  if (!moves && tileIds(tree).length >= MOST_PANES) return false;
  const rect = tileRects(tree, AREA).get(target);
  const next = moves ? placeTile(tree, target, added, side === 'down' ? 'down' : 'right') : splitTile(tree, target, added, { rect, direction: side });
  zoom(null);
  store.set(layout?.id ?? newLayoutId(), next, scope);
  changed();
  return true;
}

/** "Remove from split": the pane goes, its session keeps running. Gives the pane that takes its place. */
export function removePane(scope: string, id: string): string | null {
  const layout = store.layoutOf(id, scope);
  if (!layout) return null;
  const rest = tileIds(layout.tree).filter((other) => other !== id);
  const beside = (['left', 'right', 'up', 'down'] as const).map((side) => tileNeighbor(layout.tree, AREA, id, side)).find((other) => other);
  if (useSplitState.getState().zoomed === id) zoom(null);
  store.set(
    layout.id,
    pruneTiles(layout.tree, (other) => other !== id),
    scope,
  );
  changed();
  return beside ?? rest[0] ?? null;
}

/** The pane next to `id` in a direction, or null. */
export function neighborPane(scope: string, id: string, side: TileSide): string | null {
  const layout = store.layoutOf(id, scope);
  return layout ? tileNeighbor(layout.tree, AREA, id, side) : null;
}

export function resizeSplit(scope: string, layout: TileLayout, path: ('a' | 'b')[], ratio: number): void {
  store.set(layout.id, setTileRatio(layout.tree, path, ratio), scope);
  changed();
}

/** Takes out the panes whose sessions are gone. */
export function dropPanes(scope: string, layout: TileLayout, gone: ReadonlySet<string>): void {
  if (!gone.size) return;
  store.set(
    layout.id,
    pruneTiles(layout.tree, (id) => !gone.has(id)),
    scope,
  );
  changed();
}

/** A session that got another id (a fork, a Codex session) keeps its pane. */
export function rekeyPanes(from: string, to: string): void {
  store.rekey(from, to);
  changed();
}
