// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview's dock (dock.ts) keeps while the page is open, and the shape of the table the calls between
// its functions go through.
import type { TileNode } from '../tiles/tile-layout-model';
import type { TileMount } from '../tiles/tile-tree';
import type { TilePaneElement } from '../tiles/tile-view';
import type * as Dock from './dock';

/** What the dock keeps while the overview page is open. */
interface OverviewDock {
  mount: TileMount | null; // mountTileTree's handle over .ov-body, while the page is open
  cardsLeaf: HTMLElement | null; // the cards area's leaf: .ov-cards in a box of its own
  tree: TileNode | null; // the tree drawn
  panes: Map<string, TilePaneElement>; // docked session id -> its pane
  zoomedId: string | null; // the docked pane that fills the body (Maximize)
  observer: MutationObserver | null; // a terminal taken out of a pane (destroySession) draws the page again
  timer: ReturnType<typeof setInterval> | 0; // the panes' dots and names follow their sessions
}

export const ovDock: OverviewDock = {
  mount: null,
  cardsLeaf: null,
  tree: null,
  panes: new Map(),
  zoomedId: null,
  observer: null,
  timer: 0,
};

/**
 * This module's own functions: every call between them goes through `own`
 * (below), at call time, so a function a test replaced is the one that runs.
 */
export interface DockPage {
  isOverviewDockId: typeof Dock.isOverviewDockId;
  overviewDockValue: typeof Dock.overviewDockValue;
  overviewDock: typeof Dock.overviewDock;
  isOverviewDocked: typeof Dock.isOverviewDocked;
  saveOverviewDock: typeof Dock.saveOverviewDock;
  dockInOverview: typeof Dock.dockInOverview;
  undockFromOverview: typeof Dock.undockFromOverview;
  placeInOverviewDock: typeof Dock.placeInOverviewDock;
  splitOverviewDockPane: typeof Dock.splitOverviewDockPane;
  paintOverviewDock: typeof Dock.paintOverviewDock;
  paintOverviewDockPanes: typeof Dock.paintOverviewDockPanes;
  overviewDockLeaf: typeof Dock.overviewDockLeaf;
  fillOverviewDockPane: typeof Dock.fillOverviewDockPane;
  releaseOverviewDockPane: typeof Dock.releaseOverviewDockPane;
  saveOverviewDockRatio: typeof Dock.saveOverviewDockRatio;
  overviewDockPaneOf: typeof Dock.overviewDockPaneOf;
  toggleOverviewDockZoom: typeof Dock.toggleOverviewDockZoom;
  onOverviewDockKeydown: typeof Dock.onOverviewDockKeydown;
  rekeyOverviewDock: typeof Dock.rekeyOverviewDock;
}
