// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split layout model: a binary tree of panes, tiled the way Hyprland and
// bspwm do it (dwindle): each split halves the touched pane along its longer
// side. Pure functions with no DOM; the view (tile-view) is built on top of
// them, and createTileStore, at the end, keeps the layouts in the storage it is
// given. Formerly the classic script tile-layout-model.js; its names are page globals only in the tests' worlds (testing/page-names/views/tiles/tile-layout-model.ts).
//
// A tree is `{ split: 'row' | 'col', ratio, a, b }` with leaves `{ session: id }`
// and, for the Session Overview, one `{ cards: true }` leaf that stands for the
// cards area. `row` puts `a` left of `b`, `col` puts `a` above `b`; `ratio` is
// the share of `a`. A rect is `{ x, y, width, height }`; a path is an array of
// 'a' / 'b' steps from the root. Every operation returns a new tree and never
// changes the one it is given.

export type TileSplitKind = 'row' | 'col';
export interface TileSessionLeaf { session: string }
export interface TileCardsLeaf { cards: true }
export type TileLeaf = TileSessionLeaf | TileCardsLeaf;
export interface TileSplit { split: TileSplitKind; ratio: number; a: TileNode; b: TileNode }
export type TileNode = TileSplit | TileLeaf;
export interface TileRect { x: number; y: number; width: number; height: number }
export interface TilePoint { x: number; y: number }
export type TileSide = 'left' | 'right' | 'up' | 'down';
export type TileStep = 'a' | 'b';
/** A saved layout, as the store gives one. */
export interface TileLayout { id: string; tree: TileNode; scope: string; updatedAt: number }
/** The storage the store reads and writes (localStorage, or a test's). */
export interface TileStorage { getItem(key: string): string | null; setItem(key: string, value: string): void }
export interface TileStore {
  /** The layout of `scope` that holds session `id`: { id, tree, scope, updatedAt }, or null. */
  layoutOf(id: unknown, scope?: string): TileLayout | null;
  /** Saves a layout's tree; its sessions leave the scope's other layouts. */
  set(layoutId: unknown, tree: unknown, scope?: unknown): void;
  drop(layoutId: string): void;
  /** A session that changed id keeps its places; a layout that holds both ids keeps the new one only. */
  rekey(oldId: unknown, newId: unknown): void;
  /** Takes a session out of every layout. */
  forget(id: unknown): void;
  /** Every saved layout, as layoutOf gives one. */
  all(): TileLayout[];
}

/** Any value a caller may give for a node: the checks accept anything, as the classic script did. */
type MaybeNode = TileNode | null | undefined;
/** What the store keeps of a layout. */
interface StoredLayout { tree: TileNode; scope: string; updatedAt: number }
type Loose = Record<string, unknown>;
/** Any node's members, so that one is read from a leaf or a split without saying first which it is. */
interface AnyMembers { session?: unknown; cards?: unknown; split?: unknown }

const isObject = (value: unknown): value is Loose => !!value && typeof value === 'object';
const sessionOf = (node: AnyMembers): unknown => node.session;

export const TILE_RATIO_LIMITS = Object.freeze([0.15, 0.85] as const);
export const TILE_CARDS = Object.freeze({ cards: true as const });
export const TILE_MAX_DEPTH = 64;
export const TILE_EPSILON = 1e-6;

export function tileIsSplit(node: unknown): node is TileSplit {
  return isObject(node) && typeof node.split === 'string';
}

export function tileIsCards(node: unknown): node is TileCardsLeaf {
  return isObject(node) && node.cards === true;
}

export function tileClampRatio(ratio: number): number {
  return Math.min(TILE_RATIO_LIMITS[1], Math.max(TILE_RATIO_LIMITS[0], ratio));
}

// A deep copy, so a new tree never shares a node with the one it came from.
export function tileCopy(node: TileNode): TileNode {
  if (tileIsSplit(node)) return { split: node.split, ratio: node.ratio, a: tileCopy(node.a), b: tileCopy(node.b) };
  if (tileIsCards(node)) return { cards: true };
  return { session: node.session };
}

export function tileHasSession(node: MaybeNode, id: unknown): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasSession(node.a, id) || tileHasSession(node.b, id);
  return sessionOf(node) === id;
}

export function tileHasCards(node: MaybeNode): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasCards(node.a) || tileHasCards(node.b);
  return tileIsCards(node);
}

// How a pane splits. A forced direction wins; otherwise the longer side is
// halved (row cuts the width, col the height), and equal sides, or no rect,
// take the opposite of the parent's split (row at the root).
export function tileSplitKind(rect: TileRect | null | undefined, direction: unknown, parentSplit: TileSplitKind | null | undefined): TileSplitKind {
  if (direction === 'right') return 'row';
  if (direction === 'down') return 'col';
  if (rect && rect.width > rect.height) return 'row';
  if (rect && rect.height > rect.width) return 'col';
  if (parentSplit === 'row') return 'col';
  return 'row';
}

// Replaces the first leaf for which `match` is true with `make(kind-of-parent)`;
// the result is null when no leaf matches.
export function tileReplaceLeaf(
  node: TileNode,
  match: (leaf: TileNode) => boolean,
  make: (parentSplit: TileSplitKind | null) => TileNode,
  parentSplit: TileSplitKind | null,
): TileNode | null {
  if (tileIsSplit(node)) {
    const a = tileReplaceLeaf(node.a, match, make, node.split);
    if (a) return { split: node.split, ratio: node.ratio, a, b: tileCopy(node.b) };
    const b = tileReplaceLeaf(node.b, match, make, node.split);
    if (b) return { split: node.split, ratio: node.ratio, a: tileCopy(node.a), b };
    return null;
  }
  return match(node) ? make(parentSplit) : null;
}

// Splits the pane `targetId`: the new session goes right of it (row) or below
// it (col). `rect` is the pane's own rect. A target that is not in the tree, or
// a new id that already is, changes nothing.
export function splitTile(
  tree: MaybeNode,
  targetId: string,
  newId: string,
  { rect, direction = 'auto' }: { rect?: TileRect | null; direction?: string } = {},
): MaybeNode {
  if (!tree || tileHasSession(tree, newId) || !tileHasSession(tree, targetId)) return tree && tileCopy(tree);
  return tileReplaceLeaf(
    tree,
    node => sessionOf(node) === targetId,
    parentSplit => ({
      split: tileSplitKind(rect, direction, parentSplit),
      ratio: 0.5,
      a: { session: targetId },
      b: { session: newId },
    }),
    null,
  );
}

// Docks a session beside the cards: the cards leaf is halved, the session on
// the `a` side and the cards on `b`. `tree` is null, the lone cards leaf or a
// tree that holds the cards leaf; `rect` is the cards leaf's own rect.
export function dockBesideCards(tree: MaybeNode, id: string, rect: TileRect | null | undefined): TileNode | null {
  const dock = (parentSplit: TileSplitKind | null): TileNode => ({
    split: tileSplitKind(rect, 'auto', parentSplit),
    ratio: 0.5,
    a: { session: id },
    b: { cards: true },
  });
  if (!tree) return dock(null);
  if (tileHasSession(tree, id) || !tileHasCards(tree)) return tileCopy(tree);
  return tileReplaceLeaf(tree, tileIsCards, dock, null);
}

// Takes a session out: its sibling takes the parent's place. The last session
// of a tree leaves null, or the lone cards leaf when the cards are beside it.
export function removeTile(tree: MaybeNode, id: unknown): TileNode | null {
  if (!tree) return null;
  if (!tileIsSplit(tree)) return sessionOf(tree) === id ? null : tileCopy(tree);
  const a = removeTile(tree.a, id);
  const b = removeTile(tree.b, id);
  if (!a) return b;
  if (!b) return a;
  return { split: tree.split, ratio: tree.ratio, a, b };
}

// ---- Dropping a session on a pane (drag and drop) ----

export const TILE_DROP_SIDES: readonly TileSide[] = Object.freeze(['left', 'right', 'up', 'down'] as const);
const isDropSide = (side: unknown): side is TileSide => TILE_DROP_SIDES.some(known => known === side);

// Puts session `id` on one side of `targetId`'s pane: the pane is halved, the
// session on that half. A session already in the tree moves: it leaves its
// place first, its sibling taking that space. A drop on itself, on an id the
// tree does not hold, or on no side changes nothing.
export function placeTile(tree: MaybeNode, targetId: string, id: string, side: unknown): TileNode | null {
  if (!tree) return null;
  if (targetId === id || !isDropSide(side) || !tileHasSession(tree, targetId)) return tileCopy(tree);
  // Taking `id` out never takes `targetId` with it (they differ and the tree holds the target), so `rest` always holds the target.
  const rest = tileHasSession(tree, id) ? removeTile(tree, id) : tileCopy(tree);
  const first = side === 'left' || side === 'up';
  return rest && tileReplaceLeaf(
    rest,
    node => sessionOf(node) === targetId,
    () => ({
      split: side === 'left' || side === 'right' ? 'row' : 'col',
      ratio: 0.5,
      a: { session: first ? id : targetId },
      b: { session: first ? targetId : id },
    }),
    null,
  );
}

// The side of `rect` a drop at `point` takes: the edge nearest to it, measured
// against the pane's own proportions (so a wide pane is not all left and right).
// Null outside the pane.
export function tileDropSide(rect: TileRect | null | undefined, point: TilePoint | null | undefined): TileSide | null {
  if (!rect || !(rect.width > 0) || !(rect.height > 0) || !point) return null;
  const fx = (point.x - rect.x) / rect.width;
  const fy = (point.y - rect.y) / rect.height;
  if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
  const distances: [TileSide, number][] = [['left', fx], ['right', 1 - fx], ['up', fy], ['down', 1 - fy]];
  return distances.reduce((best, next) => (next[1] < best[1] ? next : best))[0];
}

// The half of `rect` a drop on `side` covers, for the highlight.
export function tileDropRect(rect: TileRect | null | undefined, side: unknown): TileRect | null {
  if (!rect || !isDropSide(side)) return null;
  const halfW = rect.width / 2;
  const halfH = rect.height / 2;
  if (side === 'left') return { x: rect.x, y: rect.y, width: halfW, height: rect.height };
  if (side === 'right') return { x: rect.x + halfW, y: rect.y, width: halfW, height: rect.height };
  if (side === 'up') return { x: rect.x, y: rect.y, width: rect.width, height: halfH };
  return { x: rect.x, y: rect.y + halfH, width: rect.width, height: halfH };
}

// Gives a pane another id (a session that was re-keyed keeps its place).
export function replaceTileId(tree: MaybeNode, oldId: unknown, newId: string): TileNode | null {
  return tree ? renamedTile(tree, oldId, newId) : null;
}

function renamedTile(tree: TileNode, oldId: unknown, newId: string): TileNode {
  if (tileIsSplit(tree)) return { split: tree.split, ratio: tree.ratio, a: renamedTile(tree.a, oldId, newId), b: renamedTile(tree.b, oldId, newId) };
  if (tileIsCards(tree)) return { cards: true };
  return { session: tree.session === oldId ? newId : tree.session };
}

// A session that changed id keeps its place; when the tree holds the new id
// already, the old one leaves (an id is never in a tree twice).
export function rekeyTileTree(tree: MaybeNode, oldId: unknown, newId: string): TileNode | null {
  return tileHasSession(tree, newId) ? removeTile(tree, oldId) : replaceTileId(tree, oldId, newId);
}

// Puts `subtree` in the place of the pane `id`, which it holds: a session's own
// window closed, and its panes come back where its placeholder was. The other
// sessions of `subtree` leave the tree first (an id is never in a tree twice).
// A pane that is not in the tree, or a subtree without it, changes nothing.
export function graftTile(tree: MaybeNode, id: unknown, subtree: MaybeNode): TileNode | null {
  if (!tree) return null;
  if (!subtree || !tileHasSession(tree, id) || !tileHasSession(subtree, id)) return tileCopy(tree);
  const incoming = new Set(tileIds(subtree));
  const kept = pruneTiles(tree, sid => sid === id || !incoming.has(sid));
  return kept && tileReplaceLeaf(kept, node => sessionOf(node) === id, () => tileCopy(subtree), null);
}

// Sets the ratio of the split at `path`, held within TILE_RATIO_LIMITS. A path
// that does not end on a split, or a ratio that is not a number, changes nothing.
export function setTileRatio(tree: MaybeNode, path: readonly unknown[], ratio: unknown): TileNode | null {
  if (!tree) return null;
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return tileCopy(tree);
  const walk = (node: TileNode, index: number): TileNode | null => {
    if (!tileIsSplit(node)) return null;
    if (index === path.length) return { split: node.split, ratio: tileClampRatio(ratio), a: tileCopy(node.a), b: tileCopy(node.b) };
    const step = path[index];
    if (step !== 'a' && step !== 'b') return null;
    const child = walk(node[step], index + 1);
    if (!child) return null;
    return step === 'a'
      ? { split: node.split, ratio: node.ratio, a: child, b: tileCopy(node.b) }
      : { split: node.split, ratio: node.ratio, a: tileCopy(node.a), b: child };
  };
  return walk(tree, 0) || tileCopy(tree);
}

// The rect of every leaf inside `rect`, keyed by session id or 'cards', in
// reading order (a before b).
export function tileRects(tree: MaybeNode, rect: TileRect): Map<string, TileRect> {
  const rects = new Map<string, TileRect>();
  const walk = (node: MaybeNode, r: TileRect): void => {
    if (!node) return;
    if (!tileIsSplit(node)) {
      rects.set(tileIsCards(node) ? 'cards' : node.session, { x: r.x, y: r.y, width: r.width, height: r.height });
      return;
    }
    if (node.split === 'row') {
      const width = r.width * node.ratio;
      walk(node.a, { x: r.x, y: r.y, width, height: r.height });
      walk(node.b, { x: r.x + width, y: r.y, width: r.width - width, height: r.height });
    } else {
      const height = r.height * node.ratio;
      walk(node.a, { x: r.x, y: r.y, width: r.width, height });
      walk(node.b, { x: r.x, y: r.y + height, width: r.width, height: r.height - height });
    }
  };
  walk(tree, rect);
  return rects;
}

// The session pane next to `fromId` in a direction ('left', 'right', 'up',
// 'down'): of the panes that touch its edge on that side, the one that shares
// the most of it (the first in reading order on a tie). The cards area is not a
// pane to move to. Null when there is none.
export function tileNeighbor(tree: MaybeNode, rect: TileRect, fromId: string, dir: unknown): string | null {
  const rects = tileRects(tree, rect);
  const from = rects.get(fromId);
  if (!from || fromId === 'cards') return null;
  if (!isDropSide(dir)) return null;
  const horizontal = dir === 'left' || dir === 'right';
  const edge = { left: from.x, right: from.x + from.width, up: from.y, down: from.y + from.height }[dir];
  let best: string | null = null;
  let bestOverlap = TILE_EPSILON;
  for (const [id, r] of rects) {
    if (id === fromId || id === 'cards') continue;
    const touching = {
      left: r.x + r.width,
      right: r.x,
      up: r.y + r.height,
      down: r.y,
    }[dir];
    if (Math.abs(touching - edge) > TILE_EPSILON) continue;
    const overlap = horizontal
      ? Math.min(from.y + from.height, r.y + r.height) - Math.max(from.y, r.y)
      : Math.min(from.x + from.width, r.x + r.width) - Math.max(from.x, r.x);
    if (overlap > bestOverlap + TILE_EPSILON) {
      best = id;
      bestOverlap = overlap;
    }
  }
  return best;
}

// The session ids in reading order (the cards leaf has none).
export function tileIds(tree: MaybeNode): string[] {
  if (!tree) return [];
  if (tileIsSplit(tree)) return [...tileIds(tree.a), ...tileIds(tree.b)];
  return tileIsCards(tree) ? [] : [tree.session];
}

// Drops the session leaves `keep(id)` rejects; the cards leaf always stays.
// A split that loses a side becomes the other side. A tree with nothing left
// is null; one that shrinks to the cards is the lone cards leaf.
export function pruneTiles(tree: MaybeNode, keep: (id: string) => unknown): TileNode | null {
  if (!tree) return null;
  if (!tileIsSplit(tree)) return tileIsCards(tree) || keep(tree.session) ? tileCopy(tree) : null;
  const a = pruneTiles(tree.a, keep);
  const b = pruneTiles(tree.b, keep);
  if (!a) return b;
  if (!b) return a;
  return { split: tree.split, ratio: tree.ratio, a, b };
}

// Reads a saved tree: a copy of it when the shape is right (known split kinds,
// ratios within the limits, session leaves with a non-empty id, no id twice, at
// most one cards leaf), null otherwise.
export function parseTileTree(value: unknown): TileNode | null {
  const seen = new Set<string>();
  let cards = 0;
  const read = (node: unknown, depth: number): TileNode | null => {
    if (!isObject(node) || Array.isArray(node) || depth > TILE_MAX_DEPTH) return null;
    if ('split' in node) {
      if (node.split !== 'row' && node.split !== 'col') return null;
      const { ratio } = node;
      if (typeof ratio !== 'number' || !(ratio >= TILE_RATIO_LIMITS[0] && ratio <= TILE_RATIO_LIMITS[1])) return null;
      const a = read(node.a, depth + 1);
      const b = a && read(node.b, depth + 1);
      return a && b ? { split: node.split, ratio, a, b } : null;
    }
    if ('cards' in node) {
      if (node.cards !== true || ++cards > 1) return null;
      return { cards: true };
    }
    if (typeof node.session !== 'string' || !node.session || seen.has(node.session)) return null;
    seen.add(node.session);
    return { session: node.session };
  };
  return read(value, 0);
}

// Reads the Session Overview's dock (overview.prefs.v1 `dock`): a copy of it
// when it is a valid tree that holds the cards leaf, without the sessions
// `keep(id)` rejects when it is given; null (no dock) for anything else, and
// for a dock left with the cards alone.
export function parseTileDock(value: unknown, keep?: ((id: string) => unknown) | null): TileNode | null {
  const tree = parseTileTree(value);
  if (!tree || !tileHasCards(tree)) return null;
  const kept = keep ? pruneTiles(tree, keep) : tree;
  return tileIds(kept).length > 0 ? kept : null;
}

// ---- The saved layouts ----

// The Session tab's layouts (and, later, those of a session's own window):
// { v, layouts: { id: { tree, scope, updatedAt } } }, with `scope` 'main' or
// 'window:<id>'. The overview's dock is not kept here.
export const TILE_LAYOUTS_KEY = 'tileLayouts.v1';

const isId = (id: unknown): id is string => typeof id === 'string' && id !== '';

// A saved layout when it is a good one: a tree of two sessions at least, and a scope.
function storedLayout(value: unknown): StoredLayout | null {
  if (!isObject(value)) return null;
  const tree = parseTileTree(value.tree);
  const { scope } = value;
  if (!tree || tileIds(tree).length < 2 || !isId(scope)) return null;
  return { tree, scope, updatedAt: Number(value.updatedAt) || 0 };
}

// The saved layouts that are good ones; a storage that throws or holds something unreadable counts as empty.
function readLayouts(storage: TileStorage): Record<string, StoredLayout> {
  let saved: unknown;
  try { saved = JSON.parse(storage.getItem(TILE_LAYOUTS_KEY) || 'null'); } catch { return {}; }
  const layouts = isObject(saved) && saved.layouts;
  if (!isObject(layouts) || Array.isArray(layouts)) return {};
  const valid: Record<string, StoredLayout> = {};
  for (const [id, value] of Object.entries(layouts)) {
    const layout = storedLayout(value);
    if (layout) valid[id] = layout;
  }
  return valid;
}

// A layout given a new tree: kept with two sessions or more, dropped below.
function putLayout(layouts: Record<string, StoredLayout>, id: string, tree: unknown, scope: string): void {
  const valid = parseTileTree(tree);
  if (valid && tileIds(valid).length >= 2) layouts[id] = { tree: valid, scope, updatedAt: Date.now() };
  else delete layouts[id];
}

// A layout holds two sessions at least: a set, a re-key or a forget that leaves
// it with fewer drops it. A session is in one layout per scope at most: a set
// takes its sessions out of the scope's other layouts. Every call reads the
// storage again (another window may have written it), and a storage that throws
// or holds something unreadable counts as empty.
export function createTileStore(storage: TileStorage): TileStore {
  const read = (): Record<string, StoredLayout> => readLayouts(storage);
  const write = (layouts: Record<string, StoredLayout>): void => {
    try { storage.setItem(TILE_LAYOUTS_KEY, JSON.stringify({ v: 1, layouts })); } catch {}
  };
  const entry = (id: string, layout: StoredLayout): TileLayout => ({ id, tree: tileCopy(layout.tree), scope: layout.scope, updatedAt: layout.updatedAt });
  // Applies `change(tree)` to every layout that holds `id`, and saves when one changed.
  const each = (id: string, change: (tree: TileNode) => TileNode | null): void => {
    const layouts = read();
    const touched = Object.entries(layouts).filter(([, layout]) => tileHasSession(layout.tree, id));
    for (const [layoutId, layout] of touched) putLayout(layouts, layoutId, change(layout.tree), layout.scope);
    if (touched.length) write(layouts);
  };

  return {
    layoutOf(id, scope = 'main') {
      if (!isId(id)) return null;
      const found = Object.entries(read()).find(([, layout]) => layout.scope === scope && tileHasSession(layout.tree, id));
      return found ? entry(...found) : null;
    },
    set(layoutId, tree, scope = 'main') {
      if (!isId(layoutId) || !isId(scope)) return;
      const layouts = read();
      const valid = parseTileTree(tree);
      const ids = new Set(valid ? tileIds(valid) : []);
      for (const [id, layout] of Object.entries(layouts)) {
        if (id === layoutId || layout.scope !== scope || !tileIds(layout.tree).some(sid => ids.has(sid))) continue;
        putLayout(layouts, id, pruneTiles(layout.tree, sid => !ids.has(sid)), scope);
      }
      putLayout(layouts, layoutId, valid, scope);
      write(layouts);
    },
    drop(layoutId) {
      const layouts = read();
      if (!Object.hasOwn(layouts, layoutId)) return;
      delete layouts[layoutId];
      write(layouts);
    },
    rekey(oldId, newId) {
      if (!isId(oldId) || !isId(newId) || oldId === newId) return;
      each(oldId, tree => rekeyTileTree(tree, oldId, newId));
    },
    forget(id) {
      if (isId(id)) each(id, tree => removeTile(tree, id));
    },
    all() {
      return Object.entries(read()).map(([id, layout]) => entry(id, layout));
    },
  };
}

// `store` that calls `changed` after a write that gave a layout other sessions,
// or another order of them: the sidebar lists the sessions of a layout as one
// group. A ratio is not a change (a divider is dragged many times a second).
export function watchTileStore(store: TileStore, changed: () => void): TileStore {
  const listed = (): string => JSON.stringify(store.all().map(l => [l.id, l.scope, tileIds(l.tree)]));
  const telling = (write: () => void): void => {
    const before = listed();
    write();
    if (listed() !== before) changed();
  };
  return {
    layoutOf: (id, scope) => store.layoutOf(id, scope),
    all: () => store.all(),
    set: (layoutId, tree, scope) => { telling(() => { store.set(layoutId, tree, scope); }); },
    drop: layoutId => { telling(() => { store.drop(layoutId); }); },
    rekey: (oldId, newId) => { telling(() => { store.rekey(oldId, newId); }); },
    forget: id => { telling(() => { store.forget(id); }); },
  };
}
