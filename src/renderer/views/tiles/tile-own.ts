// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The tile view's calls between its own functions, and what it takes from the app. tile-view.ts fills both when it
// loads. Its parts import this module alone, never tile-view.ts or an app module that imports it (no import cycle).
import type { TerminalEntry } from '../../terminal/terminal-manager';
import type { setActiveSession } from '../../app/shell/core';
import type { clearNotifications } from '../../app/shell/activity';
import type { showTerminalHeader } from '../../app/shell/open-session';
import type { getFilePanelState } from '../files/file-panel';
import type { SplitSourceSession, rekeyLaunchSpec } from '../split/session-split';
import { seam } from '../../state/seam';
import type * as Split from '../split/session-split';
import type * as Windows from '../session-window/host';
import type * as SessionsTab from '../sessions-tab/sessions-tab';
import type {
  createTilePane,
  disposeTilePane,
  drawTileLayout,
  fillTilePane,
  focusTilePane,
  installTileHeaderButtons,
  isTileFocusKey,
  keepTileKeysAway,
  moveTileFocus,
  newTileLayoutId,
  onTileKeydown,
  onTileProcessExited,
  paintTilePane,
  paintTilePaneHeader,
  paintTilePaneState,
  paintTilePanes,
  popOutFromHeader,
  popOutTilePane,
  refreshTileHeaderButtons,
  refreshTileView,
  rekeyTile,
  releaseTilePane,
  removeFromSplit,
  resumeTilePane,
  runTileAction,
  saveTileRatio,
  takeOutOfSplit,
  tileCurrentId,
  tileFocusAfter,
  tileHeaderSession,
  tileHeaderSessionAway,
  tileKeysInLayout,
  tileLayoutFor,
  tilePaneButtons,
  tilePaneFor,
  tilePaneMenuItems,
  tilePaneStatus,
  tileRectOf,
  tileSessionName,
  tileSessionOf,
  tileSiblingIds,
  tileSplitKindItems,
  tileStore,
  tileTargetRect,
  tileViewBlocked,
  tileViewOnScreen,
  toggleTileZoom,
  unmountTileView,
} from './tile-view';
import type { mountTileTree, tileHasLeaf } from './tile-tree';

/** The project helpers (views/projects/helpers-island.ts) as the panes call them; a page without one has none of it. */
export interface PaneHelpers {
  sessionTitle?(session: SplitSourceSession): string;
  projectForSession?(session: SplitSourceSession): { project: unknown } | null;
  rememberProjectSession?(project: unknown, id: string): void;
  saveProjectsUi?(): void;
}

/** What the tile view's parts take from the app (tile-view.ts, which imports it). */
export interface TileShell {
  // showSession and openSession run their chains (their owners' hooks: a session window and the overview wrap them).
  showSession: (id: string) => void;
  openSession: (session: SplitSourceSession) => unknown;
  overviewOpen: () => unknown;
  setActiveSession: typeof setActiveSession;
  clearNotifications: typeof clearNotifications;
  showTerminalHeader: typeof showTerminalHeader;
  helpers: () => PaneHelpers;
  refreshProjectDrawers: () => void;
  rekeyLaunchSpec: typeof rekeyLaunchSpec;
  filePanelState: typeof getFilePanelState;
  /** The pane's terminal fitted to its body, still at the bottom when it was there. */
  fitKeepingBottom: (entry: TerminalEntry) => void;
  fitAndScroll: (entry: TerminalEntry) => void;
  /** The Commands button: the palette anchored to it, or closed when it is open there. */
  toggleCommands: (button: HTMLButtonElement) => void;
  improvePrompt: (button: HTMLButtonElement) => void;
  browseFiles: () => void;
  stopSession: (id: string) => unknown;
}

export let shell: TileShell;

/** The views above the tile view that it calls: they import it, so they are given here by app/wire/sessions.ts. */
export interface TileNeighbours {
  split: typeof Split;
  windows: typeof Windows;
  sessionsTab: typeof SessionsTab;
}

export const [neighbours, setTileNeighbours] = seam<TileNeighbours>('the neighbours of the tile view');

/**
 * This module's own functions: every call between them goes through `own`
 * (tile-view.ts fills it), at call time, so a function a test replaced is the one that runs.
 */
export interface TilePage {
  tileStore: typeof tileStore;
  tileCurrentId: typeof tileCurrentId;
  mountTileTree: typeof mountTileTree;
  tileHasLeaf: typeof tileHasLeaf;
  tileViewBlocked: typeof tileViewBlocked;
  tileViewOnScreen: typeof tileViewOnScreen;
  tileSessionOf: typeof tileSessionOf;
  tileSessionName: typeof tileSessionName;
  runTileAction: typeof runTileAction;
  tileSplitKindItems: typeof tileSplitKindItems;
  tilePaneMenuItems: typeof tilePaneMenuItems;
  tilePaneFor: typeof tilePaneFor;
  createTilePane: typeof createTilePane;
  disposeTilePane: typeof disposeTilePane;
  fillTilePane: typeof fillTilePane;
  paintTilePane: typeof paintTilePane;
  tilePaneStatus: typeof tilePaneStatus;
  tilePaneButtons: typeof tilePaneButtons;
  popOutTilePane: typeof popOutTilePane;
  paintTilePaneState: typeof paintTilePaneState;
  paintTilePanes: typeof paintTilePanes;
  paintTilePaneHeader: typeof paintTilePaneHeader;
  resumeTilePane: typeof resumeTilePane;
  releaseTilePane: typeof releaseTilePane;
  unmountTileView: typeof unmountTileView;
  tileLayoutFor: typeof tileLayoutFor;
  drawTileLayout: typeof drawTileLayout;
  saveTileRatio: typeof saveTileRatio;
  refreshTileView: typeof refreshTileView;
  focusTilePane: typeof focusTilePane;
  toggleTileZoom: typeof toggleTileZoom;
  tileSiblingIds: typeof tileSiblingIds;
  tileFocusAfter: typeof tileFocusAfter;
  tileKeysInLayout: typeof tileKeysInLayout;
  keepTileKeysAway: typeof keepTileKeysAway;
  takeOutOfSplit: typeof takeOutOfSplit;
  removeFromSplit: typeof removeFromSplit;
  newTileLayoutId: typeof newTileLayoutId;
  tileTargetRect: typeof tileTargetRect;
  tileRectOf: typeof tileRectOf;
  isTileFocusKey: typeof isTileFocusKey;
  moveTileFocus: typeof moveTileFocus;
  onTileKeydown: typeof onTileKeydown;
  installTileHeaderButtons: typeof installTileHeaderButtons;
  tileHeaderSession: typeof tileHeaderSession;
  refreshTileHeaderButtons: typeof refreshTileHeaderButtons;
  tileHeaderSessionAway: typeof tileHeaderSessionAway;
  popOutFromHeader: typeof popOutFromHeader;
  rekeyTile: typeof rekeyTile;
  onTileProcessExited: typeof onTileProcessExited;
}

export let own: TilePage;

/** tile-view.ts hands over `shell`, and then `own`, as it loads: nothing calls through them before. */
export function bindTileShell(page: TileShell): void {
  shell = page;
}
export function bindTileCalls(calls: TilePage): void {
  own = calls;
}
