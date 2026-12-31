// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split layout model: a binary tree of panes, tiled the way Hyprland and
// bspwm do it (dwindle): each split halves the touched pane along its longer
// side. Pure functions with no DOM: the desktop's view (views/tiles) and the
// companion's (src/split) are built on them, and createTileStore (tile-layout-store.ts) keeps the layouts in the
// storage it is given.
//
// A tree is `{ split: 'row' | 'col', ratio, a, b }` with leaves `{ session: id }`
// and, for the Session Overview, one `{ cards: true }` leaf that stands for the
// cards area. `row` puts `a` left of `b`, `col` puts `a` above `b`; `ratio` is
// the share of `a`. A rect is `{ x, y, width, height }`; a path is an array of
// 'a' / 'b' steps from the root. Every operation returns a new tree and never
// changes the one it is given.

import type { AnyMembers, Loose, MaybeNode, TileCardsLeaf, TileNode, TilePoint, TileRect, TileSide, TileSplit, TileSplitKind } from './tile-layout-types';

const isObject = (value: unknown): value is Loose => !!value && typeof value === 'object';
const sessionOf = (node: AnyMembers): unknown => node.session;

const TILE_RATIO_LIMITS = Object.freeze([0.15, 0.85] as const);
const TILE_CARDS = Object.freeze({ cards: true as const });
const TILE_MAX_DEPTH = 64;
const TILE_EPSILON = 1e-6;

function tileIsSplit(node: unknown): node is TileSplit {
  return isObject(node) && typeof node.split === 'string';
}

function tileIsCards(node: unknown): node is TileCardsLeaf {
  return isObject(node) && node.cards === true;
}

function tileClampRatio(ratio: number): number {
  return Math.min(TILE_RATIO_LIMITS[1], Math.max(TILE_RATIO_LIMITS[0], ratio));
}

// A deep copy, so a new tree never shares a node with the one it came from.
function tileCopy(node: TileNode): TileNode {
  if (tileIsSplit(node)) return { split: node.split, ratio: node.ratio, a: tileCopy(node.a), b: tileCopy(node.b) };
  if (tileIsCards(node)) return { cards: true };
  return { session: node.session };
}

function tileHasSession(node: MaybeNode, id: unknown): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasSession(node.a, id) || tileHasSession(node.b, id);
  return sessionOf(node) === id;
}

function tileHasCards(node: MaybeNode): boolean {
  if (!node) return false;
  if (tileIsSplit(node)) return tileHasCards(node.a) || tileHasCards(node.b);
  return tileIsCards(node);
}

// How a pane splits. A forced direction wins; otherwise the longer side is
// halved (row cuts the width, col the height), and equal sides, or no rect,
// take the opposite of the parent's split (row at the root).
function tileSplitKind(rect: TileRect | null | undefined, direction: unknown, parentSplit: TileSplitKind | null | undefined): TileSplitKind {
  if (direction === 'right') return 'row';
  if (direction === 'down') return 'col';
  if (rect && rect.width > rect.height) return 'row';
  if (rect && rect.height > rect.width) return 'col';
  if (parentSplit === 'row') return 'col';
  return 'row';
}

// Replaces the first leaf for which `match` is true with `make(kind-of-parent)`;
// the result is null when no leaf matches.
function tileReplaceLeaf(node: TileNode, match: (leaf: TileNode) => boolean, make: (parentSplit: TileSplitKind | null) => TileNode, parentSplit: TileSplitKind | null): TileNode | null {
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
function splitTile(tree: MaybeNode, targetId: string, newId: string, { rect, direction = 'auto' }: { rect?: TileRect | null | undefined; direction?: string } = {}): MaybeNode {
  if (!tree || tileHasSession(tree, newId) || !tileHasSession(tree, targetId)) return tree && tileCopy(tree);
  return tileReplaceLeaf(
    tree,
    (node) => sessionOf(node) === targetId,
    (parentSplit) => ({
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
function dockBesideCards(tree: MaybeNode, id: string, rect: TileRect | null | undefined): TileNode | null {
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
function removeTile(tree: MaybeNode, id: unknown): TileNode | null {
  if (!tree) return null;
  if (!tileIsSplit(tree)) return sessionOf(tree) === id ? null : tileCopy(tree);
  const a = removeTile(tree.a, id);
  const b = removeTile(tree.b, id);
  if (!a) return b;
  if (!b) return a;
  return { split: tree.split, ratio: tree.ratio, a, b };
}

// ---- Dropping a session on a pane (drag and drop) ----

const TILE_DROP_SIDES: readonly TileSide[] = Object.freeze(['left', 'right', 'up', 'down'] as const);
const isDropSide = (side: unknown): side is TileSide => TILE_DROP_SIDES.some((known) => known === side);

// Puts session `id` on one side of `targetId`'s pane: the pane is halved, the
// session on that half. A session already in the tree moves: it leaves its
// place first, its sibling taking that space. A drop on itself, on an id the
// tree does not hold, or on no side changes nothing.
function placeTile(tree: MaybeNode, targetId: string, id: string, side: unknown): TileNode | null {
  if (!tree) return null;
  if (targetId === id || !isDropSide(side) || !tileHasSession(tree, targetId)) return tileCopy(tree);
  // Taking `id` out never takes `targetId` with it (they differ and the tree holds the target), so `rest` always holds the target.
  const rest = tileHasSession(tree, id) ? removeTile(tree, id) : tileCopy(tree);
  const first = side === 'left' || side === 'up';
  return (
    rest &&
    tileReplaceLeaf(
      rest,
      (node) => sessionOf(node) === targetId,
      () => ({
        split: side === 'left' || side === 'right' ? 'row' : 'col',
        ratio: 0.5,
        a: { session: first ? id : targetId },
        b: { session: first ? targetId : id },
      }),
      null,
    )
  );
}

// False for a rect with no width or height to divide by (NaN too).
const hasArea = (rect: TileRect): boolean => rect.width > 0 && rect.height > 0;

// The side of `rect` a drop at `point` takes: the edge nearest to it, measured
// against the pane's own proportions (so a wide pane is not all left and right).
// Null outside the pane.
function tileDropSide(rect: TileRect | null | undefined, point: TilePoint | null | undefined): TileSide | null {
  if (!rect || !hasArea(rect) || !point) return null;
  const fx = (point.x - rect.x) / rect.width;
  const fy = (point.y - rect.y) / rect.height;
  if (!(fx >= 0 && fx <= 1 && fy >= 0 && fy <= 1)) return null;
  const distances: [TileSide, number][] = [
    ['right', 1 - fx],
    ['up', fy],
    ['down', 1 - fy],
  ];
  return distances.reduce<[TileSide, number]>((best, next) => (next[1] < best[1] ? next : best), ['left', fx])[0];
}

// The half of `rect` a drop on `side` covers, for the highlight.
function tileDropRect(rect: TileRect | null | undefined, side: unknown): TileRect | null {
  if (!rect || !isDropSide(side)) return null;
  const halfW = rect.width / 2;
  const halfH = rect.height / 2;
  if (side === 'left') return { x: rect.x, y: rect.y, width: halfW, height: rect.height };
  if (side === 'right') return { x: rect.x + halfW, y: rect.y, width: halfW, height: rect.height };
  if (side === 'up') return { x: rect.x, y: rect.y, width: rect.width, height: halfH };
  return { x: rect.x, y: rect.y + halfH, width: rect.width, height: halfH };
}

// Gives a pane another id (a session that was re-keyed keeps its place).
function replaceTileId(tree: MaybeNode, oldId: unknown, newId: string): TileNode | null {
  return tree ? renamedTile(tree, oldId, newId) : null;
}

function renamedTile(tree: TileNode, oldId: unknown, newId: string): TileNode {
  if (tileIsSplit(tree)) return { split: tree.split, ratio: tree.ratio, a: renamedTile(tree.a, oldId, newId), b: renamedTile(tree.b, oldId, newId) };
  if (tileIsCards(tree)) return { cards: true };
  return { session: tree.session === oldId ? newId : tree.session };
}

// A session that changed id keeps its place; when the tree holds the new id
// already, the old one leaves (an id is never in a tree twice).
function rekeyTileTree(tree: MaybeNode, oldId: unknown, newId: string): TileNode | null {
  return tileHasSession(tree, newId) ? removeTile(tree, oldId) : replaceTileId(tree, oldId, newId);
}

// Puts `subtree` in the place of the pane `id`, which it holds: a session's own
// window closed, and its panes come back where its placeholder was. The other
// sessions of `subtree` leave the tree first (an id is never in a tree twice).
// A pane that is not in the tree, or a subtree without it, changes nothing.
function graftTile(tree: MaybeNode, id: unknown, subtree: MaybeNode): TileNode | null {
  if (!tree) return null;
  if (!subtree || !tileHasSession(tree, id) || !tileHasSession(subtree, id)) return tileCopy(tree);
  const incoming = new Set(tileIds(subtree));
  const kept = pruneTiles(tree, (sid) => sid === id || !incoming.has(sid));
  return (
    kept &&
    tileReplaceLeaf(
      kept,
      (node) => sessionOf(node) === id,
      () => tileCopy(subtree),
      null,
    )
  );
}

// Sets the ratio of the split at `path`, held within TILE_RATIO_LIMITS. A path
// that does not end on a split, or a ratio that is not a number, changes nothing.
function setTileRatio(tree: MaybeNode, path: readonly unknown[], ratio: unknown): TileNode | null {
  if (!tree) return null;
  if (typeof ratio !== 'number' || Number.isNaN(ratio)) return tileCopy(tree);
  const walk = (node: TileNode, index: number): TileNode | null => {
    if (!tileIsSplit(node)) return null;
    if (index === path.length) return { split: node.split, ratio: tileClampRatio(ratio), a: tileCopy(node.a), b: tileCopy(node.b) };
    const step = path[index];
    if (step !== 'a' && step !== 'b') return null;
    const child = walk(node[step], index + 1);
    if (!child) return null;
    return step === 'a' ? { split: node.split, ratio: node.ratio, a: child, b: tileCopy(node.b) } : { split: node.split, ratio: node.ratio, a: tileCopy(node.a), b: child };
  };
  return walk(tree, 0) || tileCopy(tree);
}

// The rect of every leaf inside `rect`, keyed by session id or 'cards', in
// reading order (a before b).
function tileRects(tree: MaybeNode, rect: TileRect): Map<string, TileRect> {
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

// The length two spans share, each given by where it starts and how long it is; negative when they are apart.
const shared = (from: number, length: number, start: number, size: number): number => Math.min(from + length, start + size) - Math.max(from, start);

// How much of `from`'s edge on the side `dir` the rect `r` shares: none when it does not touch it.
function edgeShared(from: TileRect, r: TileRect, dir: TileSide): number {
  const horizontal = dir === 'left' || dir === 'right';
  const edge = { left: from.x, right: from.x + from.width, up: from.y, down: from.y + from.height }[dir];
  const touching = {
    left: r.x + r.width,
    right: r.x,
    up: r.y + r.height,
    down: r.y,
  }[dir];
  if (Math.abs(touching - edge) > TILE_EPSILON) return 0;
  return horizontal ? shared(from.y, from.height, r.y, r.height) : shared(from.x, from.width, r.x, r.width);
}

// The session pane next to `fromId` in a direction ('left', 'right', 'up',
// 'down'): of the panes that touch its edge on that side, the one that shares
// the most of it (the first in reading order on a tie). The cards area is not a
// pane to move to. Null when there is none.
function tileNeighbor(tree: MaybeNode, rect: TileRect, fromId: string, dir: unknown): string | null {
  const rects = tileRects(tree, rect);
  const from = rects.get(fromId);
  if (!from || fromId === 'cards') return null;
  if (!isDropSide(dir)) return null;
  let best: string | null = null;
  let bestOverlap = TILE_EPSILON;
  for (const [id, r] of rects) {
    if (id === fromId || id === 'cards') continue;
    const overlap = edgeShared(from, r, dir);
    if (overlap > bestOverlap + TILE_EPSILON) {
      best = id;
      bestOverlap = overlap;
    }
  }
  return best;
}

// The session ids in reading order (the cards leaf has none).
function tileIds(tree: MaybeNode): string[] {
  if (!tree) return [];
  if (tileIsSplit(tree)) return [...tileIds(tree.a), ...tileIds(tree.b)];
  return tileIsCards(tree) ? [] : [tree.session];
}

// Drops the session leaves `keep(id)` rejects; the cards leaf always stays.
// A split that loses a side becomes the other side. A tree with nothing left
// is null; one that shrinks to the cards is the lone cards leaf.
function pruneTiles(tree: MaybeNode, keep: (id: string) => unknown): TileNode | null {
  if (!tree) return null;
  if (!tileIsSplit(tree)) return tileIsCards(tree) || keep(tree.session) ? tileCopy(tree) : null;
  const a = pruneTiles(tree.a, keep);
  const b = pruneTiles(tree.b, keep);
  if (!a) return b;
  if (!b) return a;
  return { split: tree.split, ratio: tree.ratio, a, b };
}

// What a saved tree has held so far: each session once, and one cards leaf at most.
type Seen = { sessions: Set<string>; cards: number };

const inRatioLimits = (ratio: unknown): ratio is number => typeof ratio === 'number' && ratio >= TILE_RATIO_LIMITS[0] && ratio <= TILE_RATIO_LIMITS[1];

function readSplit(node: Loose, depth: number, seen: Seen): TileNode | null {
  if (node.split !== 'row' && node.split !== 'col') return null;
  const { ratio } = node;
  if (!inRatioLimits(ratio)) return null;
  const a = readNode(node.a, depth + 1, seen);
  const b = a && readNode(node.b, depth + 1, seen);
  return a && b ? { split: node.split, ratio, a, b } : null;
}

function readCards(node: Loose, seen: Seen): TileCardsLeaf | null {
  if (node.cards !== true || ++seen.cards > 1) return null;
  return { cards: true };
}

function readSession(node: Loose, seen: Seen): TileNode | null {
  if (typeof node.session !== 'string' || !node.session || seen.sessions.has(node.session)) return null;
  seen.sessions.add(node.session);
  return { session: node.session };
}

function readNode(node: unknown, depth: number, seen: Seen): TileNode | null {
  if (!isObject(node) || Array.isArray(node) || depth > TILE_MAX_DEPTH) return null;
  if ('split' in node) return readSplit(node, depth, seen);
  return 'cards' in node ? readCards(node, seen) : readSession(node, seen);
}

// Reads a saved tree: a copy of it when the shape is right (known split kinds,
// ratios within the limits, session leaves with a non-empty id, no id twice, at
// most one cards leaf), null otherwise.
function parseTileTree(value: unknown): TileNode | null {
  return readNode(value, 0, { sessions: new Set<string>(), cards: 0 });
}

// Reads the Session Overview's dock (overview.prefs.v1 `dock`): a copy of it
// when it is a valid tree that holds the cards leaf, without the sessions
// `keep(id)` rejects when it is given; null (no dock) for anything else, and
// for a dock left with the cards alone.
function parseTileDock(value: unknown, keep?: ((id: string) => unknown) | null): TileNode | null {
  const tree = parseTileTree(value);
  if (!tree || !tileHasCards(tree)) return null;
  const kept = keep ? pruneTiles(tree, keep) : tree;
  return tileIds(kept).length > 0 ? kept : null;
}

export {
  TILE_RATIO_LIMITS,
  TILE_CARDS,
  TILE_MAX_DEPTH,
  TILE_EPSILON,
  tileIsSplit,
  tileIsCards,
  tileClampRatio,
  tileCopy,
  tileHasSession,
  tileHasCards,
  tileSplitKind,
  tileReplaceLeaf,
  splitTile,
  dockBesideCards,
  removeTile,
  TILE_DROP_SIDES,
  placeTile,
  tileDropSide,
  tileDropRect,
  replaceTileId,
  rekeyTileTree,
  graftTile,
  setTileRatio,
  tileRects,
  tileNeighbor,
  tileIds,
  pruneTiles,
  parseTileTree,
  parseTileDock,
};
export type { TileSplitKind, TileSplit, TileNode, TileRect, TileLayout, TileStorage, TileStore } from './tile-layout-types';
