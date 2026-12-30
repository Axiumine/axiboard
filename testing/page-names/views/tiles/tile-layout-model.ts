// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/tiles/tile-layout-model.ts (every name the classic tile-layout-model.js declared), for the
// tests that drive a page by them (testing/page-names/README.md).
import {
  TILE_CARDS,
  TILE_DROP_SIDES,
  TILE_EPSILON,
  TILE_MAX_DEPTH,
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
} from '../../../../src/renderer/views/tiles/tile-layout-model';
import { TILE_LAYOUTS_KEY, createTileStore } from '../../../../src/renderer/views/tiles/tile-layout-store';
import { pageWindow, publishValues } from '../../publish';
import type { Target } from '../../publish';

export function installTileLayoutModel(target: Target = pageWindow()): void {
  publishValues(target, {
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
    TILE_LAYOUTS_KEY,
    createTileStore,
  });
}
