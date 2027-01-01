// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the panes of a split layout go on a screen of characters, from the tree shared with the desktop (tile-layout):
// whole columns and rows, with a line one cell wide between two panes. And how a border moves, by a key or the mouse.
import { setTileRatio, tileClampRatio, tileIds, tileIsCards, tileIsSplit } from '@axiboard/shared/tile-layout';
import type { TileNode, TileRect, TileSide, TileSplit } from '@axiboard/shared/tile-layout-types';
import type { SplitDirection } from './pane-commands';

export type PanePath = readonly ('a' | 'b')[];

export interface Size {
  readonly width: number;
  readonly height: number;
}

export interface Pane {
  readonly session: string;
  readonly rect: TileRect;
}

export interface Divider {
  readonly path: PanePath;
  /** True when the panes are side by side: the line is upright and is dragged sideways. */
  readonly upright: boolean;
  readonly line: TileRect;
  /** What the split divides: a drag is a share of it. */
  readonly area: TileRect;
}

export interface PaneRects {
  readonly panes: readonly Pane[];
  readonly dividers: readonly Divider[];
  /** Where the Session Overview's cards go, in a tree that holds that leaf. */
  readonly cards: TileRect | null;
}

/** How far one key moves a border: a share of its split. */
export const RESIZE_STEP = 0.05;

function halves({ split, ratio }: TileSplit, area: TileRect): { a: TileRect; line: TileRect; b: TileRect } {
  const whole = split === 'row' ? area.width : area.height;
  const first = Math.round(Math.max(0, whole - 1) * ratio);
  const rest = Math.max(0, whole - first - 1);
  if (split === 'row') return { a: { ...area, width: first }, line: { ...area, x: area.x + first, width: 1 }, b: { ...area, x: area.x + first + 1, width: rest } };
  return { a: { ...area, height: first }, line: { ...area, y: area.y + first, height: 1 }, b: { ...area, y: area.y + first + 1, height: rest } };
}

/** The panes and the lines of `tree` in `area`. A leaf that is no session is the Session Overview's cards. */
export function paneRects(tree: TileNode, area: TileRect, path: PanePath = []): PaneRects {
  if (!tileIsSplit(tree)) return { panes: 'session' in tree ? [{ session: tree.session, rect: area }] : [], dividers: [], cards: tileIsCards(tree) ? area : null };
  const { a, line, b } = halves(tree, area);
  const first = paneRects(tree.a, a, [...path, 'a']);
  const second = paneRects(tree.b, b, [...path, 'b']);
  return {
    panes: [...first.panes, ...second.panes],
    dividers: [{ path, upright: tree.split === 'row', line, area }, ...first.dividers, ...second.dividers],
    cards: first.cards ?? second.cards,
  };
}

/** How many leaves a tree has. */
const leaves = (tree: TileNode): number => (tileIsSplit(tree) ? leaves(tree.a) + leaves(tree.b) : 1);

/** Even sizes: each half of a split takes the share of the panes it holds. */
export function evened(tree: TileNode): TileNode {
  if (!tileIsSplit(tree)) return tree;
  const a = evened(tree.a);
  const b = evened(tree.b);
  return { split: tree.split, ratio: tileClampRatio(leaves(a) / (leaves(a) + leaves(b))), a, b };
}

interface Above {
  readonly node: TileSplit;
  readonly path: PanePath;
}

/** The splits over a session's pane, the nearest last; null when the tree does not hold it. */
function splitsOver(tree: TileNode, session: string, path: PanePath = []): Above[] | null {
  if (!tileIsSplit(tree)) return 'session' in tree && tree.session === session ? [] : null;
  for (const half of ['a', 'b'] as const) {
    const below = splitsOver(tree[half], session, [...path, half]);
    if (below) return [{ node: tree, path }, ...below];
  }
  return null;
}

/** The way a split with no way of its own takes (tile-layout): across the one over it, to the right for a pane alone. */
export const usualSide = (tree: TileNode, session: string): SplitDirection => (splitsOver(tree, session)?.at(-1)?.node.split === 'row' ? 'down' : 'right');

/**
 * Whether a session's pane of a board of `room`, halved that way with a line between, leaves two panes of `least` or more.
 * Yes while the board is not measured: there is nothing to refuse.
 */
export function splitFits(tree: TileNode, session: string, side: SplitDirection, { room, least }: { room: Size; least: Size }): boolean {
  const pane = paneRects(tree, { x: 0, y: 0, ...room }).panes.find((one) => one.session === session);
  if (!pane || !room.width) return true;
  const { width, height } = pane.rect;
  const half = (whole: number): number => Math.floor((whole - 1) / 2);
  return side === 'right' ? half(width) >= least.width && height >= least.height : width >= least.width && half(height) >= least.height;
}

/** The tree with the border nearest to the pane moved one step towards `side`; the tree as it is when none goes so. */
export function nudged(tree: TileNode, session: string, side: TileSide): TileNode | null {
  const kind = side === 'left' || side === 'right' ? 'row' : 'col';
  const near = splitsOver(tree, session)?.findLast((one) => one.node.split === kind);
  if (!near) return tree;
  const by = side === 'left' || side === 'up' ? -RESIZE_STEP : RESIZE_STEP;
  return setTileRatio(tree, near.path, near.node.ratio + by);
}

/** The share of a split's first half for its line dragged to a cell of the area the layout is in. */
export const draggedRatio = ({ upright, area }: Divider, x: number, y: number): number => (upright ? (x - area.x) / Math.max(1, area.width - 1) : (y - area.y) / Math.max(1, area.height - 1));

/** The panes of the other half of the split a session's pane is in: the first takes the front when that pane goes. */
export function siblingsOf(tree: TileNode, session: string): string[] {
  if (!tileIsSplit(tree)) return [];
  const { a, b } = tree;
  if ('session' in a && a.session === session) return tileIds(b);
  if ('session' in b && b.session === session) return tileIds(a);
  return [...siblingsOf(a, session), ...siblingsOf(b, session)];
}
