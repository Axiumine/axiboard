// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A session of a saved layout may be only momentarily missing from the list of sessions (sessionMap): it keeps its place
// in the store, and the layout is drawn without it. Here: the tree that is drawn, and where one of its dividers is in
// the saved tree.
import { pruneTiles, tileIds, tileIsSplit } from './tile-layout-model';
import type { TileLayout, TileNode, TileStore } from './tile-layout-model';

type Listed = (id: string) => boolean;

/** The layout as it is drawn: without the sessions not listed; null with less than two left. */
function shownLayout(layout: TileLayout, listed: Listed): TileLayout | null {
  const tree = pruneTiles(layout.tree, listed);
  return tree && tileIds(tree).length >= 2 ? { ...layout, tree } : null;
}

/**
 * The layout of `id` to draw. Archived sessions leave it for good when it mounts, which it may not survive; a session
 * not listed now is only left out of it, and there is none to draw when that session is `id`.
 */
function drawableLayout(
  store: TileStore,
  id: string,
  scope: string,
  session: (id: string) => { archived?: unknown } | null | undefined,
): TileLayout | null {
  let layout = store.layoutOf(id, scope);
  if (!layout) return null;
  const tree = pruneTiles(layout.tree, sid => !session(sid)?.archived);
  if (tileIds(tree).length !== tileIds(layout.tree).length) {
    store.set(layout.id, tree, scope);
    layout = store.layoutOf(id, scope);
  }
  const listed = (sid: string): boolean => !!session(sid);
  return layout && listed(id) ? shownLayout(layout, listed) : null;
}

/** A session gone for good leaves every scope too, but from a session's window, whose list is not all there is. */
function forgetGone(store: TileStore, id: string, inSessionWindow: boolean): void {
  if (!inSessionWindow) store.forget(id);
}

/** The path in `saved` of the divider that has `path` in the drawn tree: a split with a side left out takes no step. */
function savedPath(saved: TileNode, listed: Listed, path: readonly string[]): string[] {
  const full: string[] = [];
  let node = saved;
  let taken = 0;
  while (tileIsSplit(node)) {
    let step: 'a' | 'b';
    if (!pruneTiles(node.a, listed)) step = 'b';
    else if (!pruneTiles(node.b, listed)) step = 'a';
    else if (taken < path.length) step = path[taken++] === 'a' ? 'a' : 'b';
    else break;
    full.push(step);
    node = node[step];
  }
  return full;
}

export { drawableLayout, forgetGone, savedPath, shownLayout };
