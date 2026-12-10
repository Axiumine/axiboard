// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The page globals of views/tiles/tile-view.ts (every name the classic tile-view.js declared, with tile-tree.ts's and
// TilePane.tsx's that it imported), for the tests that drive a page by them (testing/page-names/README.md): the
// functions the module calls through `tileViewCalls` are accessors over it, so a stub a test assigns reaches those
// calls; tileStoreInstance (a `let`) is an accessor over the module's variable.
import {
  TILE_DOTS_MS, TILE_ICONS, TILE_KEY_DIRECTIONS, createTilePane, disposeTilePane, drawTileLayout, fillTilePane,
  focusTilePane, installTileHeaderButtons, isTileFocusKey, isTileId, keepTileKeysAway, moveTileFocus, newTileLayoutId,
  onTileKeydown, onTileProcessExited, paintTilePane, paintTilePaneHeader, paintTilePaneState, paintTilePanes, placeTileDrop,
  placeTileSplit, popOutFromHeader, popOutTilePane, refreshTileHeaderButtons, refreshTileView, rekeyTile, releaseTilePane,
  removeFromSplit, resumeTilePane, runTileAction, saveTileRatio, syncTileLayout, takeOutOfSplit, tileButton, tileCurrentId,
  tileDropTargetAt, tileFocusAfter, tileHeaderSession, tileHeaderSessionAway, tileKeysInLayout, tileLayoutFor, tilePaneButtons,
  tilePaneFor, tilePaneMenuItems, tilePaneStatus, tileRectOf, tileSessionName, tileSessionOf, tileSiblingIds, tileSplitKindItems,
  tileState, tileStore, tileSvg, tileTargetRect, tileViewBlocked, tileViewCalls, tileViewOnScreen, tileViewPageVariables,
  toggleTileZoom, unmountTileView,
} from '../../../../src/renderer/views/tiles/tile-view';
import { TILE_EDGE, TILE_GAP, mountTileTree, tileHasLeaf } from '../../../../src/renderer/views/tiles/tile-tree';
import { claimTilePaneTerminal } from '../../../../src/renderer/views/tiles/TilePane';
import { defineOwnFunctions, pageWindow, publishAccessor, publishValues } from '../../publish';
import type { Target } from '../../publish';

/** The names on any global object (a test's vm context without a window). */
export function defineTileViewGlobals(target: Target): void {
  defineOwnFunctions(target, tileViewCalls);
}

export function installTileView(target: Target = pageWindow()): void {
  publishValues(target, {
    TILE_GAP, TILE_DOTS_MS, TILE_EDGE, tileSvg, TILE_ICONS, tileState, tileStore, isTileId, tileCurrentId, mountTileTree,
    tileHasLeaf, tileViewBlocked, tileViewOnScreen, tileSessionOf, tileSessionName, tileButton, runTileAction,
    tileSplitKindItems, tilePaneMenuItems, tilePaneFor, createTilePane, disposeTilePane, fillTilePane, claimTilePaneTerminal, paintTilePane,
    tilePaneStatus, tilePaneButtons, popOutTilePane, paintTilePaneState, paintTilePanes, paintTilePaneHeader,
    resumeTilePane, releaseTilePane, unmountTileView, tileLayoutFor, drawTileLayout, saveTileRatio, refreshTileView,
    syncTileLayout, focusTilePane, toggleTileZoom, tileSiblingIds, tileFocusAfter, tileKeysInLayout, keepTileKeysAway,
    takeOutOfSplit, removeFromSplit, newTileLayoutId, tileTargetRect, tileRectOf, placeTileSplit, placeTileDrop,
    tileDropTargetAt, TILE_KEY_DIRECTIONS, isTileFocusKey, moveTileFocus, onTileKeydown, installTileHeaderButtons,
    tileHeaderSession, refreshTileHeaderButtons, tileHeaderSessionAway, popOutFromHeader, rekeyTile, onTileProcessExited,
  });
  // What a test assigns to one of the names reaches the calls between them.
  defineTileViewGlobals(target);
  for (const [name, variable] of Object.entries(tileViewPageVariables)) publishAccessor(target, name, variable.get, variable.set as (value: never) => void);
}
