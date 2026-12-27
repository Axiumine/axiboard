// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split layout model, on the TypeScript module itself: the checks, split and dock, remove and place, the rects and the
// neighbours, and what a saved tree has to be to be read (the store of the layouts is in tile-layout-store.test.tsx).
import { describe, expect, it } from 'vitest';
import {
  TILE_CARDS,
  TILE_RATIO_LIMITS,
  dockBesideCards,
  graftTile,
  parseTileDock,
  parseTileTree,
  placeTile,
  pruneTiles,
  rekeyTileTree,
  removeTile,
  replaceTileId,
  setTileRatio,
  splitTile,
  tileClampRatio,
  tileCopy,
  tileDropRect,
  tileDropSide,
  tileHasCards,
  tileHasSession,
  tileIds,
  tileIsCards,
  tileIsSplit,
  tileNeighbor,
  tileRects,
  tileReplaceLeaf,
  tileSplitKind,
} from './tile-layout-model';
import type { TileNode, TileRect, TileSplit, TileSplitKind } from './tile-layout-model';
import { unchecked } from '../../../../testing/stand-in';

const leaf = (id: string): TileNode => ({ session: id });
const CARDS: TileNode = { cards: true };
const split = (kind: TileSplitKind, a: TileNode, b: TileNode, ratio = 0.5): TileNode => ({ split: kind, ratio, a, b });
const WIDE: TileRect = { x: 0, y: 0, width: 1600, height: 900 };
function rectOf(tree: TileNode | null | undefined, id: string): TileRect {
  const found = tileRects(tree, WIDE).get(id);
  if (!found) throw new Error(`no rect for ${id}`);
  return found;
}

/** A tree known to be a split. */
function asSplit(tree: TileNode | null): TileSplit {
  if (!tree || !tileIsSplit(tree)) throw new Error('not a split');
  return tree;
}

describe('the checks and the copy', () => {
  it('tell a split from a card leaf from a session, whatever they are given', () => {
    expect([tileIsSplit(null), tileIsSplit('row'), tileIsSplit({}), tileIsSplit({ split: 4 }), tileIsSplit(split('row', leaf('A'), leaf('B')))]).toEqual([false, false, false, false, true]);
    expect([tileIsCards(null), tileIsCards(7), tileIsCards({ cards: false }), tileIsCards(CARDS)]).toEqual([false, false, false, true]);
  });

  it('hold the ratio within the limits', () => {
    expect(TILE_RATIO_LIMITS).toEqual([0.15, 0.85]);
    expect(TILE_CARDS).toEqual({ cards: true });
    expect([tileClampRatio(0.01), tileClampRatio(0.5), tileClampRatio(3)]).toEqual([0.15, 0.5, 0.85]);
  });

  it('copy a tree down to its leaves, sharing no node', () => {
    const tree = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    const copy = tileCopy(tree);
    expect(copy).toEqual(tree);
    expect(copy).not.toBe(tree);
    expect(asSplit(copy).b).not.toBe(asSplit(tree).b);
    expect(tileCopy(CARDS)).not.toBe(CARDS);
    expect(tileCopy(leaf('A'))).toEqual(leaf('A'));
  });

  it('know the sessions and the cards a tree holds', () => {
    const tree = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    expect([tileHasSession(tree, 'A'), tileHasSession(tree, 'B'), tileHasSession(tree, 'Z'), tileHasSession(null, 'A'), tileHasSession(CARDS, 'A')]).toEqual([true, true, false, false, false]);
    expect([tileHasCards(tree), tileHasCards(CARDS), tileHasCards(leaf('A')), tileHasCards(null), tileHasCards(split('row', leaf('A'), leaf('B')))]).toEqual([true, true, false, false, false]);
  });

  it('list the ids in reading order, without the cards', () => {
    expect(tileIds(null)).toEqual([]);
    expect(tileIds(CARDS)).toEqual([]);
    expect(tileIds(leaf('A'))).toEqual(['A']);
    expect(tileIds(split('row', split('col', leaf('A'), CARDS), leaf('B')))).toEqual(['A', 'B']);
  });
});

describe('how a pane splits', () => {
  const tall: TileRect = { x: 0, y: 0, width: 500, height: 900 };
  const square: TileRect = { x: 0, y: 0, width: 600, height: 600 };

  it('takes a forced direction, else halves the longer side', () => {
    expect(tileSplitKind(tall, 'right', null)).toBe('row');
    expect(tileSplitKind(WIDE, 'down', null)).toBe('col');
    expect(tileSplitKind(WIDE, 'auto', null)).toBe('row');
    expect(tileSplitKind(tall, 'auto', null)).toBe('col');
  });

  it('alternates from the parent when the sides are equal or there is no rect', () => {
    expect(tileSplitKind(square, 'auto', null)).toBe('row');
    expect(tileSplitKind(square, 'auto', 'row')).toBe('col');
    expect(tileSplitKind(square, 'auto', 'col')).toBe('row');
    expect(tileSplitKind(undefined, 'auto', 'row')).toBe('col');
    expect(tileSplitKind(null, 'auto', undefined)).toBe('row');
  });

  it('replaces the first leaf that matches, or says there is none', () => {
    const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')));
    const make = (parent: TileSplitKind | null): TileNode => split('row', leaf(String(parent)), leaf('N'));
    const matchB = (node: TileNode): boolean => tileHasSession(node, 'B') && !tileIsSplit(node);
    expect(tileReplaceLeaf(tree, matchB, make, null)).toEqual(split('row', leaf('A'), split('col', split('row', leaf('col'), leaf('N')), leaf('C'))));
    expect(tileReplaceLeaf(tree, (node) => tileHasSession(node, 'A') && !tileIsSplit(node), make, null)).toEqual(split('row', split('row', leaf('row'), leaf('N')), split('col', leaf('B'), leaf('C'))));
    expect(tileReplaceLeaf(tree, (node) => tileHasSession(node, 'C') && !tileIsSplit(node), make, null)).toEqual(split('row', leaf('A'), split('col', leaf('B'), split('row', leaf('col'), leaf('N')))));
    expect(tileReplaceLeaf(tree, () => false, make, null)).toBeNull();
  });

  it('splitTile splits the touched pane, and leaves a tree alone for an unknown or repeated id', () => {
    const first = splitTile(leaf('A'), 'A', 'B', { rect: WIDE });
    expect(first).toEqual(split('row', leaf('A'), leaf('B')));
    const second = splitTile(first, 'B', 'C', { rect: rectOf(first, 'B') });
    expect(second).toEqual(split('row', leaf('A'), split('col', leaf('B'), leaf('C'))));
    expect(splitTile(leaf('A'), 'A', 'B', { rect: tall })).toEqual(split('col', leaf('A'), leaf('B')));
    expect(splitTile(leaf('A'), 'A', 'B', { rect: tall, direction: 'right' })).toEqual(split('row', leaf('A'), leaf('B')));
    expect(splitTile(leaf('A'), 'A', 'B')).toEqual(split('row', leaf('A'), leaf('B')));
    const tree = split('row', leaf('A'), leaf('B'));
    expect(splitTile(tree, 'Z', 'C', { rect: WIDE })).toEqual(tree);
    expect(splitTile(tree, 'A', 'B', { rect: WIDE })).toEqual(tree);
    expect(splitTile(tree, 'A', 'B', { rect: WIDE })).not.toBe(tree);
    expect(splitTile(null, 'A', 'B')).toBeNull();
  });

  it('docks a session beside the cards, halving the cards area each time', () => {
    const first = dockBesideCards(null, 'A', WIDE);
    expect(first).toEqual(split('row', leaf('A'), CARDS));
    const second = dockBesideCards(first, 'B', rectOf(first, 'cards'));
    expect(second).toEqual(split('row', leaf('A'), split('col', leaf('B'), CARDS)));
    expect(dockBesideCards(CARDS, 'A', WIDE)).toEqual(split('row', leaf('A'), CARDS));
    expect(dockBesideCards(null, 'A', undefined)).toEqual(split('row', leaf('A'), CARDS));
    expect(dockBesideCards(null, 'A', { x: 0, y: 0, width: 400, height: 900 })).toEqual(split('col', leaf('A'), CARDS));
    const plainTree = split('row', leaf('A'), leaf('B'));
    expect(dockBesideCards(plainTree, 'C', WIDE)).toEqual(plainTree);
    expect(dockBesideCards(first, 'A', WIDE)).toEqual(first);
  });
});

describe('removing, moving and re-keying', () => {
  const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')));

  it('removeTile gives the space to the sibling, and the last pane leaves null', () => {
    expect(removeTile(tree, 'B')).toEqual(split('row', leaf('A'), leaf('C')));
    expect(removeTile(tree, 'A')).toEqual(split('col', leaf('B'), leaf('C')));
    expect(removeTile(split('row', leaf('A'), leaf('B')), 'A')).toEqual(leaf('B'));
    expect(removeTile(leaf('A'), 'A')).toBeNull();
    expect(removeTile(leaf('A'), 'Z')).toEqual(leaf('A'));
    expect(removeTile(null, 'A')).toBeNull();
    expect(removeTile(tree, 'Z')).toEqual(tree);
    expect(removeTile(split('row', leaf('A'), CARDS), 'A')).toEqual(CARDS);
  });

  it('placeTile puts a session on a side of a pane, and moves one that is in the tree', () => {
    expect(placeTile(leaf('A'), 'A', 'B', 'right')).toEqual(split('row', leaf('A'), leaf('B')));
    expect(placeTile(leaf('A'), 'A', 'B', 'left')).toEqual(split('row', leaf('B'), leaf('A')));
    expect(placeTile(leaf('A'), 'A', 'B', 'down')).toEqual(split('col', leaf('A'), leaf('B')));
    expect(placeTile(leaf('A'), 'A', 'B', 'up')).toEqual(split('col', leaf('B'), leaf('A')));
    expect(placeTile(tree, 'A', 'C', 'left')).toEqual(split('row', split('row', leaf('C'), leaf('A')), leaf('B')));
    expect(placeTile(tree, 'C', 'B', 'down')).toEqual(split('row', leaf('A'), split('col', leaf('C'), leaf('B'))));
  });

  it('placeTile changes nothing for a drop on itself, on an unknown pane, or on no side', () => {
    const two = split('row', leaf('A'), leaf('B'));
    expect(placeTile(two, 'A', 'A', 'left')).toEqual(two);
    expect(placeTile(two, 'Z', 'C', 'left')).toEqual(two);
    expect(placeTile(two, 'A', 'C', 'middle')).toEqual(two);
    expect(placeTile(null, 'A', 'B', 'left')).toBeNull();
  });

  it('replaceTileId and rekeyTileTree follow a session that changed id', () => {
    const withCards = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    expect(replaceTileId(withCards, 'B', 'B2')).toEqual(split('row', leaf('A'), split('col', leaf('B2'), CARDS)));
    expect(replaceTileId(withCards, 'Z', 'Z2')).toEqual(withCards);
    expect(replaceTileId(null, 'A', 'A2')).toBeNull();
    expect(rekeyTileTree(withCards, 'A', 'A2')).toEqual(split('row', leaf('A2'), split('col', leaf('B'), CARDS)));
    expect(rekeyTileTree(withCards, 'A', 'B')).toEqual(split('col', leaf('B'), CARDS));
    expect(rekeyTileTree(withCards, 'Z', 'Z2')).toEqual(withCards);
    expect(rekeyTileTree(null, 'A', 'A2')).toBeNull();
  });

  it('graftTile puts the layout of a closed window where its session was', () => {
    const away = split('col', leaf('X'), leaf('Y'));
    const home = split('row', leaf('A'), leaf('X'));
    expect(graftTile(home, 'X', away)).toEqual(split('row', leaf('A'), split('col', leaf('X'), leaf('Y'))));
    expect(graftTile(split('row', leaf('X'), CARDS), 'X', away)).toEqual(split('row', split('col', leaf('X'), leaf('Y')), CARDS));
    expect(graftTile(split('row', leaf('Y'), split('col', leaf('A'), leaf('X'))), 'X', away)).toEqual(split('col', leaf('A'), split('col', leaf('X'), leaf('Y'))));
    expect(graftTile(home, 'Z', away)).toEqual(home);
    expect(graftTile(home, 'A', away)).toEqual(home);
    expect(graftTile(home, 'X', null)).toEqual(home);
    expect(graftTile(null, 'X', away)).toBeNull();
  });

  it('pruneTiles drops the sessions that are rejected, and keeps the cards', () => {
    const withCards = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    expect(pruneTiles(withCards, (id) => id !== 'B')).toEqual(split('row', leaf('A'), CARDS));
    expect(pruneTiles(withCards, (id) => id === 'B')).toEqual(split('col', leaf('B'), CARDS));
    expect(pruneTiles(withCards, () => true)).toEqual(withCards);
    expect(pruneTiles(withCards, () => false)).toEqual(CARDS);
    expect(pruneTiles(split('row', leaf('A'), leaf('B')), () => false)).toBeNull();
    expect(pruneTiles(split('row', leaf('A'), leaf('B')), (id) => id === 'A')).toEqual(leaf('A'));
    expect(pruneTiles(null, () => true)).toBeNull();
  });
});

describe('ratios, rects and neighbours', () => {
  const tree = split('row', leaf('A'), split('col', leaf('B'), leaf('C')));

  it('setTileRatio holds the ratio within the limits and ignores a path that is no split', () => {
    expect(asSplit(setTileRatio(tree, [], 0.3)).ratio).toBeCloseTo(0.3);
    expect(asSplit(setTileRatio(tree, [], 0.01)).ratio).toBeCloseTo(0.15);
    expect(asSplit(setTileRatio(tree, [], 5)).ratio).toBeCloseTo(0.85);
    const nested = asSplit(setTileRatio(tree, ['b'], 0.7));
    expect(nested.ratio).toBeCloseTo(0.5);
    expect(asSplit(nested.b).ratio).toBeCloseTo(0.7);
    const aside = asSplit(setTileRatio(split('row', split('col', leaf('A'), leaf('B')), leaf('C')), ['a'], 0.3));
    expect(asSplit(aside.a).ratio).toBeCloseTo(0.3);
    expect(setTileRatio(tree, ['a'], 0.3)).toEqual(tree);
    expect(setTileRatio(tree, ['b', 'a', 'a'], 0.3)).toEqual(tree);
    expect(setTileRatio(tree, ['x'], 0.3)).toEqual(tree);
    expect(setTileRatio(tree, [], Number.NaN)).toEqual(tree);
    expect(setTileRatio(tree, [], '0.3')).toEqual(tree);
    expect(setTileRatio(null, [], 0.3)).toBeNull();
    expect(rectOf(setTileRatio(tree, [], 0.25), 'A').width).toBe(400);
  });

  it('tileRects fills the area, with the offset, in reading order', () => {
    const shaped = split('row', leaf('A'), split('col', leaf('B'), CARDS, 0.25), 0.4);
    const rects = tileRects(shaped, { x: 10, y: 20, width: 1000, height: 800 });
    expect([...rects.keys()]).toEqual(['A', 'B', 'cards']);
    expect(rects.get('A')).toEqual({ x: 10, y: 20, width: 400, height: 800 });
    expect(rects.get('B')).toEqual({ x: 410, y: 20, width: 600, height: 200 });
    expect(rects.get('cards')).toEqual({ x: 410, y: 220, width: 600, height: 600 });
    expect(tileRects(null, WIDE).size).toBe(0);
  });

  it('tileNeighbor finds the adjacent pane in each direction', () => {
    const grid = split('row', leaf('A'), split('col', leaf('B'), split('row', leaf('C'), leaf('D'))));
    const near = (id: string, dir: string) => tileNeighbor(grid, WIDE, id, dir);
    expect([near('A', 'right'), near('A', 'left'), near('A', 'up'), near('A', 'down')]).toEqual(['B', null, null, null]);
    expect([near('B', 'left'), near('B', 'down'), near('B', 'up'), near('B', 'right')]).toEqual(['A', 'C', null, null]);
    expect([near('C', 'up'), near('C', 'right'), near('C', 'left'), near('D', 'left'), near('D', 'up'), near('D', 'down')]).toEqual(['B', 'D', 'A', 'C', 'B', null]);
    expect(near('Z', 'left')).toBeNull();
    expect(near('A', 'sideways')).toBeNull();
    expect(near('cards', 'left')).toBeNull();
  });

  it('tileNeighbor prefers the most overlap, and is never the cards area', () => {
    const uneven = split('row', leaf('A'), split('col', leaf('B'), leaf('C'), 1 / 3));
    expect(tileNeighbor(uneven, WIDE, 'A', 'right')).toBe('C');
    expect(tileNeighbor(uneven, WIDE, 'B', 'left')).toBe('A');
    const corner = split('row', split('col', leaf('A'), leaf('B')), split('col', leaf('C'), leaf('D')));
    expect(tileNeighbor(corner, WIDE, 'A', 'right')).toBe('C');
    expect(tileNeighbor(corner, WIDE, 'A', 'down')).toBe('B');
    const docked = split('row', leaf('A'), split('col', CARDS, leaf('B'), 0.7));
    expect(tileNeighbor(docked, WIDE, 'A', 'right')).toBe('B');
    expect(tileNeighbor(split('row', leaf('A'), CARDS), WIDE, 'A', 'right')).toBeNull();
    expect(tileNeighbor(split('row', leaf('A'), leaf('B')), WIDE, 'A', 'down')).toBeNull();
  });
});

describe('dropping a session on a pane', () => {
  const rect: TileRect = { x: 100, y: 50, width: 400, height: 200 };

  it('the drop side is the edge nearest to the pointer, for the proportions of the pane', () => {
    expect(tileDropSide(rect, { x: 110, y: 150 })).toBe('left');
    expect(tileDropSide(rect, { x: 490, y: 150 })).toBe('right');
    expect(tileDropSide(rect, { x: 300, y: 55 })).toBe('up');
    expect(tileDropSide(rect, { x: 300, y: 245 })).toBe('down');
    expect(tileDropSide(rect, { x: 300, y: 90 })).toBe('up');
  });

  it('there is none outside the pane, for an empty pane or without a pointer', () => {
    expect(tileDropSide(rect, { x: 90, y: 150 })).toBeNull();
    expect(tileDropSide(rect, { x: 300, y: 300 })).toBeNull();
    expect(tileDropSide({ x: 0, y: 0, width: 0, height: 10 }, { x: 0, y: 5 })).toBeNull();
    expect(tileDropSide({ x: 0, y: 0, width: 10, height: 0 }, { x: 5, y: 0 })).toBeNull();
    expect(tileDropSide(null, { x: 0, y: 0 })).toBeNull();
    expect(tileDropSide(rect, null)).toBeNull();
  });

  it('the rect a side covers is that half of the pane', () => {
    expect(tileDropRect(rect, 'left')).toEqual({ x: 100, y: 50, width: 200, height: 200 });
    expect(tileDropRect(rect, 'right')).toEqual({ x: 300, y: 50, width: 200, height: 200 });
    expect(tileDropRect(rect, 'up')).toEqual({ x: 100, y: 50, width: 400, height: 100 });
    expect(tileDropRect(rect, 'down')).toEqual({ x: 100, y: 150, width: 400, height: 100 });
    expect(tileDropRect(rect, 'middle')).toBeNull();
    expect(tileDropRect(null, 'left')).toBeNull();
  });
});

describe('reading a saved tree', () => {
  it('copies a valid tree, a lone session and a lone cards leaf', () => {
    const good = split('row', leaf('A'), split('col', leaf('B'), CARDS, 0.3), 0.6);
    expect(parseTileTree(good)).toEqual(good);
    expect(parseTileTree(good)).not.toBe(good);
    expect(parseTileTree(leaf('A'))).toEqual(leaf('A'));
    expect(parseTileTree(CARDS)).toEqual(CARDS);
  });

  it('reads null for anything the view could not draw', () => {
    const bad: unknown[] = [
      split('row', leaf('A'), leaf('B'), 2),
      split('row', leaf('A'), leaf('B'), 0.1),
      split('row', leaf('A'), leaf('B'), Number.NaN),
      { split: 'row', ratio: 'x', a: leaf('A'), b: leaf('B') },
      split('row', unchecked<TileNode>({}), leaf('B')),
      split('row', leaf('A'), leaf('')),
      split('row', leaf('A'), leaf('A')),
      split('row', leaf('A'), split('col', leaf('B'), leaf('A'))),
      { split: 'diagonal', ratio: 0.5, a: leaf('A'), b: leaf('B') },
      { split: 'row', ratio: 0.5, a: leaf('A'), b: null },
      split('row', CARDS, split('col', leaf('A'), CARDS)),
      { cards: false },
      { session: 7 },
      '{"session":"A"}',
      'row',
      null,
      undefined,
      42,
      [],
      {},
    ];
    for (const value of bad) expect(parseTileTree(value), JSON.stringify(value)).toBeNull();
  });

  it('reads null for a tree nested deeper than the limit', () => {
    let deep: TileNode = leaf('L0');
    for (let i = 1; i <= 66; i++) deep = split('row', deep, leaf(`L${i}`));
    expect(parseTileTree(deep)).toBeNull();
    let fine: TileNode = leaf('L0');
    for (let i = 1; i <= 30; i++) fine = split('row', fine, leaf(`L${i}`));
    expect(parseTileTree(fine)).toEqual(fine);
  });

  it('reads the dock of the overview: a tree with the cards and a session at least', () => {
    const dock = split('row', leaf('A'), split('col', leaf('B'), CARDS));
    expect(parseTileDock(dock)).toEqual(dock);
    expect(parseTileDock(dock)).not.toBe(dock);
    const none: unknown[] = [null, undefined, 'row', { side: 'right' }, CARDS, split('row', leaf('A'), leaf('B')), split('row', leaf('A'), CARDS, 0.95)];
    for (const value of none) expect(parseTileDock(value), JSON.stringify(value)).toBeNull();
    expect(parseTileDock(dock, (id) => id === 'B')).toEqual(split('col', leaf('B'), CARDS));
    expect(parseTileDock(dock, () => false)).toBeNull();
    expect(parseTileDock(dock, () => true)).toEqual(dock);
    expect(parseTileDock(dock, null)).toEqual(dock);
  });
});
