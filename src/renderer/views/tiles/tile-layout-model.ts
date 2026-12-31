// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The split layout model, which the companion shares: shared/src/tile-layout.ts. Its names are page globals only in the
// tests' worlds (testing/page-names/views/tiles/tile-layout-model.ts).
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
} from '../../../../shared/src/tile-layout';
export type { TileSplitKind, TileSplit, TileNode, TileRect, TileLayout, TileStorage, TileStore } from '../../../../shared/src/tile-layout';
