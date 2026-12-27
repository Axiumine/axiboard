// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Drawing a tile tree (was the top of the classic script tile-view.js) ---
//
// mountTileTree draws any tree of the layout model in a container: a
// .tile-root holding, for each leaf, the element renderLeaf(key) gives (key:
// the session id, or 'cards'), placed by its share of the root, and a
// .tile-divider for each split. The leaves are FOREIGN elements (the Session
// tab's panes, the Session Overview's dock with its cards area), so this stays
// imperative: it lays them out and never renders them.
//
// tileIsSplit, tileIsCards and setTileRatio are imported from tile-layout-model.ts.
import { present } from '../../../common/present';
import { DividerDrag } from './tile-drag';
import type { Divider, Rect } from './tile-drag';
import { setTileRatio, tileIsCards, tileIsSplit } from './tile-layout-model';
import type { TileNode } from './tile-layout-model';

export const TILE_GAP = 3; // px between a pane and the divider beside it
export const TILE_EDGE = 1e-6;

/** What mountTileTree gives back. */
export interface TileMount {
  root: HTMLElement;
  update(next: TileNode | null, options?: { focusedId?: string | null; zoomedId?: string | null }): void;
  destroy(): void;
}

export interface TileTreeOptions {
  renderLeaf?: (key: string) => HTMLElement;
  onRatio?: (path: string[], ratio: number) => void;
  focusedId?: string | null;
  zoomedId?: string | null;
}

/** What a mounted tree keeps between draws. */
interface TreeState {
  root: HTMLElement;
  leaves: Map<string, HTMLElement>; // key -> element
  dividers: Map<string, Divider>; // path ('', 'a', 'ab'…) -> { el, path, rect, row }
  drag: DividerDrag;
  renderLeaf: TileTreeOptions['renderLeaf'];
  current: TileNode | null;
  focused: string | null;
  zoomed: string | null;
}

/** What one draw has seen, and whether a leaf fills the root. */
interface Drawn {
  keys: Set<string>;
  paths: Set<string>;
  zoomOn: boolean;
}

interface DividerPlace {
  path: string[];
  rect: Rect;
  row: boolean;
  at: number;
  hidden: boolean;
}

const WHOLE: Rect = { x: 0, y: 0, width: 100, height: 100 };
const pct = (value: number): string => `${Math.round(value * 1000) / 1000}%`;
// A side on the root's edge touches it; an inner side leaves room for its divider.
const inner = (from: number): string => (from > TILE_EDGE && from < 100 - TILE_EDGE ? `calc(${pct(from)} + ${TILE_GAP}px)` : '0px');

function place(el: HTMLElement, r: Rect): void {
  el.style.left = inner(r.x);
  el.style.top = inner(r.y);
  el.style.right = inner(100 - r.x - r.width);
  el.style.bottom = inner(100 - r.y - r.height);
}

function dividerAt(state: TreeState, { path, rect, row }: DividerPlace): Divider {
  const key = path.join('');
  const existing = state.dividers.get(key);
  if (existing) return existing;
  const el = document.createElement('div');
  el.className = 'tile-divider';
  el.addEventListener('pointerdown', (e) => state.drag.start(e, key));
  state.root.appendChild(el);
  const divider = { el, path, rect, row };
  state.dividers.set(key, divider);
  return divider;
}

function drawDivider(state: TreeState, spec: DividerPlace): void {
  const { path, rect, row, at, hidden } = spec;
  const divider = dividerAt(state, spec);
  Object.assign(divider, { path, rect, row });
  const { el } = divider;
  el.classList.toggle('tile-divider-row', row);
  el.classList.toggle('tile-divider-col', !row);
  el.hidden = hidden;
  el.style.left = row ? `calc(${pct(at)} - ${TILE_GAP}px)` : pct(rect.x);
  el.style.top = row ? pct(rect.y) : `calc(${pct(at)} - ${TILE_GAP}px)`;
  el.style.width = row ? `${TILE_GAP * 2}px` : pct(rect.width);
  el.style.height = row ? pct(rect.height) : `${TILE_GAP * 2}px`;
}

function drawLeaf(state: TreeState, key: string, r: Rect, zoomOn: boolean): void {
  let el = state.leaves.get(key);
  if (!el) {
    el = present(state.renderLeaf, 'renderLeaf')(key);
    state.leaves.set(key, el);
  }
  if (el.parentNode !== state.root) state.root.appendChild(el);
  el.classList.add('tile-leaf');
  el.classList.toggle('focused', key === state.focused);
  el.hidden = zoomOn && key !== state.zoomed;
  place(el, zoomOn && key === state.zoomed ? { ...WHOLE } : r);
}

/** The rects of a split's two sides, and where its divider is. */
function halves(split: 'row' | 'col', ratio: number, r: Rect): { row: boolean; a: Rect; b: Rect; at: number } {
  const row = split === 'row';
  const share = (row ? r.width : r.height) * ratio;
  const a = row ? { x: r.x, y: r.y, width: share, height: r.height } : { x: r.x, y: r.y, width: r.width, height: share };
  const b = row ? { x: r.x + share, y: r.y, width: r.width - share, height: r.height } : { x: r.x, y: r.y + share, width: r.width, height: r.height - share };
  return { row, a, b, at: row ? r.x + share : r.y + share };
}

function walk(state: TreeState, node: TileNode | null, box: { rect: Rect; path: string[] }, drawn: Drawn): void {
  if (!node) return;
  const { rect, path } = box;
  if (tileIsSplit(node)) {
    const { row, a, b, at } = halves(node.split, node.ratio, rect);
    drawDivider(state, { path, rect, row, at, hidden: drawn.zoomOn });
    drawn.paths.add(path.join(''));
    walk(state, node.a, { rect: a, path: [...path, 'a'] }, drawn);
    walk(state, node.b, { rect: b, path: [...path, 'b'] }, drawn);
    return;
  }
  const key = tileIsCards(node) ? 'cards' : (node as { session: string }).session;
  drawn.keys.add(key);
  drawLeaf(state, key, rect, drawn.zoomOn);
}

/** Takes out the leaves and dividers the tree no longer has. */
function dropGone(state: TreeState, { keys, paths }: Drawn): void {
  const { root, leaves, dividers, drag } = state;
  for (const [key, el] of leaves) {
    if (keys.has(key)) continue;
    leaves.delete(key);
    // The same element may stand for a new key now (a re-keyed session).
    if (![...leaves.values()].includes(el) && el.parentNode === root) el.remove();
  }
  for (const [key, divider] of dividers) {
    if (paths.has(key)) continue;
    drag.dividerGone(divider);
    divider.el.remove();
    dividers.delete(key);
  }
}

function drawTree(state: TreeState): void {
  const zoomOn = state.zoomed != null && tileHasLeaf(state.current, state.zoomed);
  state.root.classList.toggle('tile-zoomed', zoomOn);
  const drawn: Drawn = { keys: new Set<string>(), paths: new Set<string>(), zoomOn };
  walk(state, state.current, { rect: { ...WHOLE }, path: [] }, drawn);
  dropGone(state, drawn);
}

/**
 * Draws `tree` in `container`: a .tile-root holding, for each leaf, the element
 * renderLeaf(key) gives (key: the session id, or 'cards'), placed by its share
 * of the root, and a .tile-divider for each split. Dragging a divider resizes
 * live and calls onRatio(path, ratio) when it is let go. The leaf `focusedId`
 * has .focused; with `zoomedId`, that leaf alone fills the root (tmux's zoom).
 *
 * update(tree, { focusedId, zoomedId }) draws another tree in the same root:
 * leaves already in it stay where they are in the DOM (a terminal keeps its
 * focus), new ones are asked of renderLeaf, and those that left are taken out.
 * destroy() removes the root with whatever is still in it.
 */
export function mountTileTree(container: Element, tree: TileNode | null, { renderLeaf, onRatio, focusedId = null, zoomedId = null }: TileTreeOptions = {}): TileMount {
  const root = document.createElement('div');
  root.className = 'tile-root';
  const dividers = new Map<string, Divider>();
  // A divider dragged resizes live; it is let go with onRatio, or ends with nothing told when its divider leaves the tree.
  const drag = new DividerDrag({
    root,
    divider: (key) => dividers.get(key),
    resize: (path, ratio) => {
      state.current = setTileRatio(state.current, path, ratio);
      drawTree(state);
    },
    commit: (path, ratio) => {
      if (typeof onRatio === 'function') onRatio(path, ratio);
    },
  });
  const state: TreeState = { root, leaves: new Map(), dividers, drag, renderLeaf, current: tree, focused: focusedId, zoomed: zoomedId };

  drawTree(state);
  container.appendChild(root);
  return {
    root,
    update(next, { focusedId: nextFocus = state.focused, zoomedId: nextZoom = state.zoomed } = {}) {
      state.current = next;
      state.focused = nextFocus;
      state.zoomed = nextZoom;
      drawTree(state);
    },
    destroy() {
      drag.end();
      root.remove();
      state.leaves.clear();
      state.dividers.clear();
    },
  };
}

/** Whether `key` is a leaf of the tree (a session id, or 'cards'). */
export function tileHasLeaf(node: TileNode | null | undefined, key: string): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasLeaf(node.a, key) || tileHasLeaf(node.b, key);
  return tileIsCards(node) ? key === 'cards' : (node as { session: string }).session === key;
}
