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

interface Divider { el: HTMLElement; path: string[]; rect: Rect; row: boolean }
interface Rect { x: number; y: number; width: number; height: number }
interface DragState { divider: Divider; pointerId: number; box: DOMRect; ratio: number | null }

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
export function mountTileTree(
  container: Element,
  tree: TileNode | null,
  { renderLeaf, onRatio, focusedId = null, zoomedId = null }: TileTreeOptions = {},
): TileMount {
  const root = document.createElement('div');
  root.className = 'tile-root';
  const leaves = new Map<string, HTMLElement>(); // key -> element
  const dividers = new Map<string, Divider>(); // path ('', 'a', 'ab'…) -> { el, path, rect, row }
  let current = tree;
  let focused = focusedId;
  let zoomed = zoomedId;
  let drag: DragState | null = null;

  const pct = (value: number): string => `${Math.round(value * 1000) / 1000}%`;
  // A side on the root's edge touches it; an inner side leaves room for its divider.
  const inner = (from: number): string => (from > TILE_EDGE && from < 100 - TILE_EDGE ? `calc(${pct(from)} + ${TILE_GAP}px)` : '0px');
  const place = (el: HTMLElement, r: Rect): void => {
    el.style.left = inner(r.x);
    el.style.top = inner(r.y);
    el.style.right = inner(100 - r.x - r.width);
    el.style.bottom = inner(100 - r.y - r.height);
  };

  function draw(): void {
    const keys = new Set<string>();
    const paths = new Set<string>();
    const zoomOn = zoomed != null && tileHasLeaf(current, zoomed);
    root.classList.toggle('tile-zoomed', zoomOn);
    const walk = (node: TileNode | null, r: Rect, path: string[]): void => {
      if (!node) return;
      if (tileIsSplit(node)) {
        const row = node.split === 'row';
        const share = (row ? r.width : r.height) * node.ratio;
        const a = row ? { x: r.x, y: r.y, width: share, height: r.height } : { x: r.x, y: r.y, width: r.width, height: share };
        const b = row
          ? { x: r.x + share, y: r.y, width: r.width - share, height: r.height }
          : { x: r.x, y: r.y + share, width: r.width, height: r.height - share };
        drawDivider(path, r, row, row ? r.x + share : r.y + share, zoomOn);
        paths.add(path.join(''));
        walk(node.a, a, [...path, 'a']);
        walk(node.b, b, [...path, 'b']);
        return;
      }
      const key = tileIsCards(node) ? 'cards' : (node as { session: string }).session;
      keys.add(key);
      let el = leaves.get(key);
      if (!el) {
        el = (renderLeaf as (key: string) => HTMLElement)(key);
        leaves.set(key, el);
      }
      if (el.parentNode !== root) root.appendChild(el);
      el.classList.add('tile-leaf');
      el.classList.toggle('focused', key === focused);
      el.hidden = zoomOn && key !== zoomed;
      place(el, zoomOn && key === zoomed ? { x: 0, y: 0, width: 100, height: 100 } : r);
    };
    walk(current, { x: 0, y: 0, width: 100, height: 100 }, []);
    for (const [key, el] of leaves) {
      if (keys.has(key)) continue;
      leaves.delete(key);
      // The same element may stand for a new key now (a re-keyed session).
      if (![...leaves.values()].includes(el) && el.parentNode === root) el.remove();
    }
    for (const [key, divider] of dividers) {
      if (paths.has(key)) continue;
      divider.el.remove();
      dividers.delete(key);
    }
  }

  function drawDivider(path: string[], rect: Rect, row: boolean, at: number, hidden: boolean): void {
    const key = path.join('');
    let divider = dividers.get(key);
    if (!divider) {
      const el = document.createElement('div');
      el.className = 'tile-divider';
      el.addEventListener('pointerdown', e => startDrag(e, key));
      root.appendChild(el);
      divider = { el, path, rect, row };
      dividers.set(key, divider);
    }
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

  function startDrag(e: PointerEvent, key: string): void {
    const divider = dividers.get(key);
    if (e.button !== 0 || !divider || drag) return;
    e.preventDefault();
    e.stopPropagation();
    drag = { divider, pointerId: e.pointerId, box: root.getBoundingClientRect(), ratio: null };
    try { divider.el.setPointerCapture(e.pointerId); } catch {}
    divider.el.addEventListener('pointermove', moveDrag);
    divider.el.addEventListener('pointerup', endDrag);
    divider.el.addEventListener('pointercancel', endDrag);
    root.classList.add('tile-dragging', divider.row ? 'tile-dragging-row' : 'tile-dragging-col');
  }

  function moveDrag(e: PointerEvent): void {
    if (!drag || e.pointerId !== drag.pointerId) return;
    const { divider, box } = drag;
    const { rect, row } = divider;
    const along = row ? (e.clientX - box.left) / box.width : (e.clientY - box.top) / box.height;
    const ratio = (along * 100 - (row ? rect.x : rect.y)) / (row ? rect.width : rect.height);
    if (!Number.isFinite(ratio)) return;
    current = setTileRatio(current, divider.path, ratio);
    drag.ratio = ratio;
    draw();
  }

  function endDrag(e?: PointerEvent): void {
    if (!drag || (e && e.pointerId !== drag.pointerId)) return;
    const { divider, ratio, pointerId } = drag;
    drag = null;
    divider.el.removeEventListener('pointermove', moveDrag);
    divider.el.removeEventListener('pointerup', endDrag);
    divider.el.removeEventListener('pointercancel', endDrag);
    try { divider.el.releasePointerCapture(pointerId); } catch {}
    root.classList.remove('tile-dragging', 'tile-dragging-row', 'tile-dragging-col');
    if (ratio !== null && typeof onRatio === 'function') onRatio(divider.path, ratio);
  }

  draw();
  container.appendChild(root);
  return {
    root,
    update(next, { focusedId: nextFocus = focused, zoomedId: nextZoom = zoomed } = {}) {
      current = next;
      focused = nextFocus;
      zoomed = nextZoom;
      draw();
    },
    destroy() {
      if (drag) endDrag();
      root.remove();
      leaves.clear();
      dividers.clear();
    },
  };
}

/** Whether `key` is a leaf of the tree (a session id, or 'cards'). */
export function tileHasLeaf(node: TileNode | null | undefined, key: string): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasLeaf(node.a, key) || tileHasLeaf(node.b, key);
  return tileIsCards(node) ? key === 'cards' : (node as { session: string }).session === key;
}
