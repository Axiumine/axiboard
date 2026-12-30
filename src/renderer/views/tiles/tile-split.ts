// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Sessions put into and taken out of a layout (Split, Remove from split, a drop), and the keys that move between panes.
import { present } from '../../../common/present';
import { app, el } from '../../app/shell/state';
import { nodeOf } from '../../ui/event-target';
import { activeElementInPage } from '../sidebar/owner-document';
import { placeTile, removeTile, splitTile, tileIds, tileIsCards, tileIsSplit, tileNeighbor } from './tile-layout-model';
import type { TileLayout, TileNode, TileRect } from './tile-layout-model';
import { own, shell } from './tile-own';
import { TILE_KEY_DIRECTIONS, isTileId, tileOpen, tileState } from './tile-state';
import type { TileSeen } from './tile-state';

/** The ids of the subtree beside session `id` (the one that takes its place when it leaves). */
export function tileSiblingIds(node: TileNode | null | undefined, id: string): string[] {
  if (!tileIsSplit(node)) return [];
  if (!tileIsSplit(node.a) && !tileIsCards(node.a) && node.a.session === id) return tileIds(node.b);
  if (!tileIsSplit(node.b) && !tileIsCards(node.b) && node.b.session === id) return tileIds(node.a);
  return [...own.tileSiblingIds(node.a, id), ...own.tileSiblingIds(node.b, id)];
}

/** The live pane that takes the focus when `id` leaves or stops: beside it first. */
export function tileFocusAfter(tree: TileNode | null | undefined, id: string): string | null {
  const live = (sid: string): boolean => sid !== id && tileOpen().has(sid);
  return own.tileSiblingIds(tree, id).find(live) || tileIds(tree).find(live) || null;
}

/**
 * Where the keys are: in the layout, or nowhere (the page's body). Only then
 * may a change the user did not make in it (a pane that ended on its own) move
 * them to a pane: typing in the file panel, a search field or a dialog goes on
 * there.
 */
export function tileKeysInLayout(): boolean {
  const active = activeElementInPage();
  return !active || active === document.body || !!tileState.mount?.root.contains(active);
}

function showAfterTakingOut(next: string | null, onScreen: boolean, keys: boolean): void {
  // The pane beside it takes the focus; with none live, the session itself stays in sight, alone.
  const away = keys ? null : activeElementInPage();
  if (onScreen && next) {
    shell.showSession(next);
    own.keepTileKeysAway(away);
    return;
  }
  own.refreshTileView();
  if (onScreen && keys && app.activeSessionId) tileOpen().get(app.activeSessionId)?.terminal.focus();
}

/**
 * Takes session `id` out of its layout; the session keeps running. A layout
 * left with one session goes, and that session shows alone. `seen` is what was
 * on screen before (an exit is handled once the terminal is already gone),
 * and whether the keys were in the layout (`keys`, tileKeysInLayout).
 */
export function takeOutOfSplit(id: string, { onScreen, focused, keys = true }: TileSeen): boolean {
  id = own.tileCurrentId(id);
  const store = own.tileStore();
  const layout = store.layoutOf(id, tileState.scope);
  if (!layout) return false;
  const next = focused ? own.tileFocusAfter(layout.tree, id) : null;
  store.set(layout.id, removeTile(layout.tree, id), tileState.scope);
  if (tileState.layoutId !== layout.id || own.tileViewBlocked()) return true;
  if (tileState.zoomedId === id) tileState.zoomedId = null;
  own.releaseTilePane(id);
  showAfterTakingOut(next, onScreen, keys);
  return true;
}

/** "Remove from split": the session leaves the layout and keeps running. */
export function removeFromSplit(id: string): boolean {
  return own.takeOutOfSplit(id, { onScreen: own.tileViewOnScreen(), focused: tileState.focusedId === own.tileCurrentId(id) });
}

/** The rect a split of `id` halves: its pane's, or its terminal's when it is shown alone. */
export function tileTargetRect(id: string): TileRect | undefined {
  return own.tileRectOf(tileState.panes.get(id) || tileOpen().get(id)?.element);
}

/** An element's rect on screen, as the model takes it; undefined while it is not laid out. */
export function tileRectOf(el: Element | null | undefined): TileRect | undefined {
  const box = el?.isConnected ? el.getBoundingClientRect() : null;
  return box && box.width > 0 && box.height > 0 ? { x: box.left, y: box.top, width: box.width, height: box.height } : undefined;
}

/** Puts the split in the target's layout (made for a session shown alone); gives the layout that was there. */
function storeSplit(targetId: string, newId: string, { direction, scope }: { direction: string; scope: string }): TileLayout | null {
  const store = own.tileStore();
  const layout = store.layoutOf(targetId, scope);
  const tree = splitTile(layout ? layout.tree : { session: targetId }, targetId, newId, { rect: own.tileTargetRect(targetId) ?? null, direction });
  store.set(layout ? layout.id : own.newTileLayoutId(), tree, scope);
  return layout;
}

function showSplit(layout: TileLayout | null, newId: string): void {
  if (layout && layout.id === tileState.layoutId) tileState.zoomedId = null;
  shell.showSession(newId);
}

/**
 * splitSession's default place: the new session goes beside `targetId` in its
 * layout of `scope` (one is made for a session shown alone), then takes the
 * focus, as any session started from here does.
 */
export function placeTileSplit(targetId: string, newId: string, { direction = 'auto', scope = tileState.scope }: { direction?: string | undefined; scope?: string | undefined } = {}): boolean {
  targetId = own.tileCurrentId(targetId);
  newId = own.tileCurrentId(newId);
  if (!isTileId(targetId) || !isTileId(newId) || targetId === newId) return false;
  const layout = storeSplit(targetId, newId, { direction, scope });
  if (scope !== tileState.scope || shell.overviewOpen()) return true; // shown when the view comes back
  showSplit(layout, newId);
  return true;
}

/**
 * A session dropped on a side of `targetId` (drag and drop, sessions-tab.js):
 * it takes that half of the target's pane, in the target's layout of this
 * window (one is made for a session shown alone). One already in the layout
 * moves there; one in another layout leaves it (the store keeps a session in
 * one layout per scope). Then it takes the focus. True when it was placed.
 */
export function placeTileDrop(targetId: string, id: string, side: string): boolean {
  targetId = own.tileCurrentId(targetId);
  id = own.tileCurrentId(id);
  if (!isTileId(targetId) || !isTileId(id) || targetId === id || own.tileViewBlocked()) return false;
  const store = own.tileStore();
  const layout = store.layoutOf(targetId, tileState.scope);
  const before = layout ? layout.tree : { session: targetId };
  const tree = placeTile(before, targetId, id, side);
  if (!tree || JSON.stringify(tree) === JSON.stringify(before)) return false;
  store.set(layout ? layout.id : own.newTileLayoutId(), tree, tileState.scope);
  tileState.zoomedId = null;
  shell.showSession(id);
  return true;
}

/** The session shown alone, when it is under the drag, and its rect. */
function aloneDropTarget(): { id: string; rect: TileRect | undefined } | null {
  if (own.tileViewOnScreen() || !app.activeSessionId) return null;
  const entry = tileOpen().get(app.activeSessionId);
  const container = entry?.element;
  if (!container?.classList.contains('visible') || container.parentNode !== el('terminalsEl')) return null;
  return { id: app.activeSessionId, rect: own.tileRectOf(container) };
}

/** Where a drag over the terminals would drop: the pane (or the session shown alone) under the point, and its rect. */
export function tileDropTargetAt(element: Element): { id: string; rect: TileRect | undefined } | null {
  if (own.tileViewBlocked() || !el('terminalsEl').contains(element)) return null;
  const pane = element.closest<HTMLElement>('.tile-pane');
  if (pane && tileState.mount?.root.contains(pane) && !pane.hidden) {
    return { id: own.tileCurrentId(String(pane.dataset.sessionId)), rect: own.tileRectOf(pane) };
  }
  return aloneDropTarget();
}

/** The next live pane that way; stopped panes are passed over. */
export function moveTileFocus(dir: string): boolean {
  if (!tileState.tree || !tileState.focusedId) return false;
  if (tileState.zoomedId) own.toggleTileZoom(tileState.zoomedId);
  const whole = { x: 0, y: 0, width: 100, height: 100 };
  let from = tileState.focusedId;
  for (let step = 0; step < tileState.panes.size; step++) {
    const next = tileNeighbor(tileState.tree, whole, from, dir);
    if (!next) return false;
    if (tileOpen().has(next)) return own.focusTilePane(next);
    from = next;
  }
  return false;
}

export function onTileKeydown(e: KeyboardEvent): void {
  if (!own.isTileFocusKey(e) || !own.tileViewOnScreen()) return;
  // Only from the layout itself (or nowhere in particular), not from an editor beside it.
  if (e.target !== document.body && !present(tileState.mount, 'layout').root.contains(nodeOf(e.target))) return;
  e.preventDefault();
  e.stopPropagation();
  own.moveTileFocus(String(TILE_KEY_DIRECTIONS[e.key]));
}
