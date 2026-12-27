// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The layout in #terminals: drawn from the store, updated, maximized and taken away.
import { present } from '../../../common/present';
import { el } from '../../app/shell/state';
import { pruneTiles, setTileRatio, tileIds } from './tile-layout-model';
import type { TileLayout, TileNode } from './tile-layout-model';
import { drawableLayout, savedPath, shownLayout } from './tile-missing';
import { own } from './tile-own';
import { TILE_DOTS_MS, isTileId, tileOpen, tileState } from './tile-state';

export function unmountTileView(): void {
  for (const id of [...tileState.panes.keys()]) own.releaseTilePane(id);
  tileState.mount?.destroy();
  tileState.mount = null;
  tileState.layoutId = null;
  tileState.tree = null;
  tileState.focusedId = null;
  tileState.zoomedId = null;
  clearInterval(tileState.dotsTimer || undefined);
  tileState.dotsTimer = 0;
}

/** Archived sessions leave a layout when it mounts; one not listed now keeps its place in it (tile-missing.ts). */
export function tileLayoutFor(id: unknown): TileLayout | null {
  return isTileId(id) ? drawableLayout(own.tileStore(), id, tileState.scope, own.tileSessionOf) : null;
}

const isListed = (sid: string): boolean => !!own.tileSessionOf(sid);

/** The tree in the root already there, or a new mount. */
function mountOrUpdate(tree: TileNode, options: { focusedId: string; zoomedId: string | null }): void {
  if (tileState.mount?.root.isConnected) {
    tileState.mount.update(tree, options);
    return;
  }
  tileState.mount?.destroy();
  tileState.mount = own.mountTileTree(el('terminalsEl'), tree, {
    ...options,
    renderLeaf: (id) => own.tilePaneFor(id),
    onRatio: (path, ratio) => own.saveTileRatio(path, ratio),
  });
}

/** Draws a layout in #terminals (made the first time, updated after), `focusId` in focus. */
export function drawTileLayout(layout: TileLayout, focusId: string): boolean {
  const ids = tileIds(layout.tree);
  if (tileState.zoomedId && !ids.includes(tileState.zoomedId)) tileState.zoomedId = null;
  for (const id of [...tileState.panes.keys()]) if (!ids.includes(id)) own.releaseTilePane(id);
  const options = { focusedId: focusId, zoomedId: tileState.zoomedId };
  mountOrUpdate(layout.tree, options);
  tileState.layoutId = layout.id;
  tileState.tree = layout.tree;
  tileState.focusedId = focusId;
  let moved = false;
  for (const id of ids) moved = own.fillTilePane(id) || moved;
  if (!tileState.dotsTimer) tileState.dotsTimer = setInterval(() => own.paintTilePanes(), TILE_DOTS_MS);
  return moved;
}

export function saveTileRatio(path: string[], ratio: number): void {
  const store = own.tileStore();
  const layout = store.all().find((l) => l.id === tileState.layoutId);
  if (!layout) return;
  const tree = setTileRatio(layout.tree, savedPath(layout.tree, isListed, path), ratio);
  store.set(layout.id, tree, layout.scope);
  tileState.tree = pruneTiles(tree, isListed);
}

/** Draws the layout on screen again from the store (a pane left, a session stopped). */
export function refreshTileView(): void {
  if (!tileState.mount || own.tileViewBlocked()) return;
  const saved = own
    .tileStore()
    .all()
    .find((l) => l.id === tileState.layoutId);
  const layout = saved && shownLayout(saved, isListed);
  if (!layout) {
    own.unmountTileView();
    own.refreshTileHeaderButtons();
    return;
  }
  const ids = tileIds(layout.tree);
  const focus = ids.find((id) => id === tileState.focusedId) || ids.find((id) => tileOpen().has(id)) || ids[0];
  own.drawTileLayout(layout, present(focus, 'pane to focus'));
  own.refreshTileHeaderButtons();
}

/** Maximize: the pane fills the layout (tmux's zoom), again to put it back. */
export function toggleTileZoom(id: string): boolean {
  id = own.tileCurrentId(id);
  if (!tileState.mount || !tileState.panes.has(id) || own.tileViewBlocked()) return false;
  tileState.zoomedId = tileState.zoomedId === id ? null : id;
  tileState.mount.update(tileState.tree, { focusedId: tileState.focusedId, zoomedId: tileState.zoomedId });
  for (const paneId of tileState.panes.keys()) own.paintTilePane(paneId);
  if (tileState.zoomedId) own.focusTilePane(id);
  return true;
}
