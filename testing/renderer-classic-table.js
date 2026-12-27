// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The classic scripts that renderer-classic.js stands for, each with the modules that replaced it.

/**
 * The deleted classic scripts and what stands for each: the modules (paths
 * under src/renderer, without extension) and the exports it declared as
 * globals. `install` names the exports that publish the rest on `window` (run
 * only when the context has a window).
 * `globals` names exports called with the context's global object, in any
 * context (with or without a window): they define what a name list cannot, such
 * as a global made when first read.
 * @type {Record<string, { modules: string[], names: string[], install?: string[], globals?: string[] }>}
 */
const LEGACY = {
  // R22a: the app shell (app.js; src/renderer/app/shell). installAppShell publishes its state and functions on window
  // and runs what the script ran at its top level on the page's first DOMContentLoaded listener. First, as in
  // islands/index.tsx (right after the store bridge).
  'app.js': {
    modules: ['app/shell/install'],
    names: [],
    install: ['installAppShell'],
  },
  'tile-layout-model.js': {
    modules: ['views/tiles/tile-layout-model'],
    names: [
      'TILE_RATIO_LIMITS', 'TILE_CARDS', 'TILE_MAX_DEPTH', 'TILE_EPSILON', 'TILE_DROP_SIDES', 'TILE_LAYOUTS_KEY',
      'tileIsSplit', 'tileIsCards', 'tileClampRatio', 'tileCopy', 'tileHasSession', 'tileHasCards', 'tileSplitKind',
      'tileReplaceLeaf', 'splitTile', 'dockBesideCards', 'removeTile', 'placeTile', 'tileDropSide', 'tileDropRect',
      'replaceTileId', 'rekeyTileTree', 'graftTile', 'setTileRatio', 'tileRects', 'tileNeighbor', 'tileIds',
      'pruneTiles', 'parseTileTree', 'parseTileDock', 'createTileStore',
    ],
    install: ['installTileLayoutModel'],
  },
  'session-split.js': {
    modules: ['views/split/session-split'],
    names: [
      'SESSION_LAUNCH_SPECS_KEY', 'SESSION_LAUNCH_SPECS_MAX', 'LAUNCH_SPEC_ONE_OFF', 'isLaunchSpecObject',
      'launchSpecTarget', 'readLaunchSpecs', 'writeLaunchSpecs', 'cleanLaunchSpec', 'rememberLaunchSpec',
      'rekeyLaunchSpec', 'splitSpecFor', 'splitSourceSession', 'defaultSplitPlace', 'splitTargetFor',
      'normalizeSplitKind', 'splitSession', 'splitFormOverrides', 'splitSessionWithConfiguration',
      'splitKindItems', 'splitMenuItems',
    ],
    // splitSession and splitSessionWithConfiguration are accessors over the table the module's calls go through.
    globals: ['defineSessionSplitGlobals'],
    install: ['installSessionSplit'],
  },
  'tile-view.js': {
    modules: ['views/tiles/tile-tree', 'views/tiles/TilePane', 'views/tiles/tile-view'],
    names: [
      'TILE_GAP', 'TILE_DOTS_MS', 'TILE_EDGE', 'tileSvg', 'TILE_ICONS', 'tileState', 'tileStore', 'isTileId', 'tileCurrentId',
      'mountTileTree', 'tileHasLeaf', 'tileViewBlocked', 'tileViewOnScreen', 'tileSessionOf', 'tileSessionName', 'tileButton',
      'runTileAction', 'tileSplitKindItems', 'tilePaneMenuItems', 'tilePaneFor', 'createTilePane', 'disposeTilePane',
      'fillTilePane', 'claimTilePaneTerminal', 'paintTilePane', 'tilePaneStatus', 'tilePaneButtons', 'popOutTilePane', 'paintTilePaneState',
      'paintTilePanes', 'paintTilePaneHeader', 'resumeTilePane', 'releaseTilePane', 'unmountTileView', 'tileLayoutFor',
      'drawTileLayout', 'saveTileRatio', 'refreshTileView', 'syncTileLayout', 'focusTilePane', 'toggleTileZoom',
      'tileSiblingIds', 'tileFocusAfter', 'tileKeysInLayout', 'keepTileKeysAway', 'takeOutOfSplit', 'removeFromSplit',
      'newTileLayoutId', 'tileTargetRect', 'tileRectOf', 'placeTileSplit', 'placeTileDrop', 'tileDropTargetAt',
      'TILE_KEY_DIRECTIONS', 'isTileFocusKey', 'moveTileFocus', 'onTileKeydown', 'installTileHeaderButtons',
      'tileHeaderSession', 'refreshTileHeaderButtons', 'tileHeaderSessionAway', 'popOutFromHeader', 'rekeyTile',
      'onTileProcessExited',
    ],
    // The names the module calls through `own` are accessors over it, so a test's stub reaches those calls.
    globals: ['defineTileViewGlobals'],
    // tileStoreInstance (a `let`) is a page variable installTileView defines, bound to the module's.
    install: ['installTileView'],
  },
  'grid-view.js': {
    modules: ['views/grid/grid-view'],
    names: [
      'wrapInGridCard', 'unwrapGridCards', 'focusGridCard', 'showGridView', 'updateGridColumns', 'initGridObservers',
      'hideGridView', 'toggleGridView', 'sessionNavRows', 'getOrderedOpenSessionIds', 'navigateSession',
      'navigateGrid', 'isLineJumpKey', 'isTextEditingTarget', 'isSessionNavKey', 'handleSessionNavKey',
    ],
    // The names the module calls through `own` are accessors over it, so a test's stub reaches those calls.
    globals: ['defineGridViewGlobals'],
    install: ['installGridView'],
  },
  'task-runner.js': {
    modules: ['views/task-runner/task-runner'],
    names: [
      'taskViewKey', 'findProject', 'hydrateProjectTasks', 'runningTaskCount', 'createProjectTaskButton', 'updateTaskButton',
      'updateProjectTaskButtons', 'closeTaskPopover', 'taskStateText', 'renderTaskPopover', 'showTaskPopover',
      'dismissTaskPopover', 'createTaskLogView', 'fitTaskLog', 'updateTaskHeader', 'showTaskLog', 'leaveTaskLogView',
      'runProjectTask', 'restartProjectTask', 'applyTaskRun', 'restoreActiveTaskView', 'taskLogViews', 'tasksByPath',
    ],
    // activeTaskView and openTaskPopover are page variables: installTaskRunner defines them.
    install: ['installTaskRunner'],
  },
  'session-overview-model.js': {
    modules: ['views/overview/session-overview-model'],
    names: [
      'OVERVIEW_PREFS_KEY', 'OVERVIEW_PROJECT_PREFS_KEY', 'OVERVIEW_LAYOUTS', 'OVERVIEW_LIMITS', 'OVERVIEW_DAY_MS',
      'overviewDefaults', 'overviewClamp', 'normalizeOverviewPrefs', 'loadOverviewPrefs', 'saveOverviewPrefs',
      'overviewFiltersActive', 'periodOf', 'passesPeriod', 'liveStateOf', 'overviewCliOf', 'orderCards', 'buildOverview',
      'overviewPlaces', 'layoutGeometry', 'pageSlice', 'createOverviewLifecycle',
    ],
    // OVERVIEW_CLIS, _CLI_LABELS, _SORTS, _GROUPS, _PERIODS, _PERIOD_BUCKETS, _STATUS_BUCKETS, _DEFAULTS and _ALL_KEY are
    // made from SessionViewModel when first read.
    globals: ['defineOverviewLazyGlobals'],
    install: ['installSessionOverviewModel'],
  },
  'session-overview-dock.js': {
    modules: ['views/overview/dock'],
    names: [
      'ovDock', 'isOverviewDockId', 'overviewDockValue', 'overviewDock', 'isOverviewDocked', 'saveOverviewDock',
      'dockInOverview', 'undockFromOverview', 'placeInOverviewDock', 'splitOverviewDockPane', 'overviewDockMenuItems',
      'overviewSplitMenuItems', 'mountOverviewDock', 'unmountOverviewDock', 'pruneOverviewDock', 'drawOverviewDock',
      'paintOverviewDock', 'paintOverviewDockPanes', 'overviewDockLeaf', 'fillOverviewDockPane', 'releaseOverviewDockPane',
      'saveOverviewDockRatio', 'overviewDockPaneOf', 'overviewDockZoomedId', 'toggleOverviewDockZoom',
      'onOverviewDockKeydown', 'rekeyOverviewDock',
    ],
    // The window.api listeners (re-keys, busy state) are registered by the install, with a window.
    install: ['installOverviewDock'],
  },
  'session-overview-panel.js': {
    modules: ['views/overview/panel'],
    // Every name it declared is defined by defineOverviewPanelGlobals (overviewSearch as an accessor) in any context,
    // and published by installOverviewPanel (with its DOMContentLoaded listener) when the context has a window.
    names: [],
    globals: ['defineOverviewPanelGlobals'],
    install: ['installOverviewPanel'],
  },
  'session-overview.js': {
    modules: ['views/overview/overview'],
    // Every name it declared is defined by defineOverviewGlobals (the `let`s others read and assign as accessors bound to
    // the module's variables) in any context, and published by installSessionOverview (with its DOMContentLoaded
    // listener) when the context has a window.
    names: [],
    globals: ['defineOverviewGlobals'],
    install: ['installSessionOverview'],
  },
  // R18b: the closed cards, the group headers' + and ⋯, the hand tool and a project's Sessions tab. Each module's
  // define…Globals defines every name its script declared, in any context; install… publishes them on window
  // (sessions-tab with its DOMContentLoaded listener: the bar and the drag listeners).
  'session-overview-closed.js': {
    modules: ['views/overview/closed'], names: [], globals: ['defineOverviewClosedGlobals'], install: ['installOverviewClosed'],
  },
  'session-overview-groups.js': {
    modules: ['views/overview/groups'], names: [], globals: ['defineOverviewGroupsGlobals'], install: ['installOverviewGroups'],
  },
  'session-overview-pan.js': {
    modules: ['views/overview/pan'], names: [], globals: ['defineOverviewPanGlobals'], install: ['installOverviewPan'],
  },
  'sessions-tab.js': {
    modules: ['views/sessions-tab/sessions-tab'], names: [], globals: ['defineSessionsTabGlobals'], install: ['installSessionsTab'],
  },
  // R21: the Sessions tab's pure modules (what it lists and in which order; what a search shows), now under views/sidebar.
  // SESSION_STATUS_FILTERS and SESSION_PIN_FILTERS are made from SessionViewModel when first read.
  'session-list.js': {
    modules: ['views/sidebar/session-list'],
    names: [
      'SESSION_ORDERS', 'SESSION_LIST_DEFAULTS', 'FLAT_SESSIONS_KEY', 'SESSION_LIST_STORAGE_KEYS', 'sessionListChoices',
      'validSessionListChoice', 'loadSessionListPrefs', 'saveSessionListPrefs', 'sessionFiltersActive', 'filterSessionsByPrefs',
      'compareByOrder', 'sortSessionsByOrder', 'orderRenderItems', 'truncateRenderItems', 'sessionFolderLabel', 'flatSessionsFolder',
    ],
    globals: ['defineSessionListLazyGlobals'],
  },
  'search-results.js': {
    modules: ['views/sidebar/search-results'],
    names: ['sessionTitleMatches', 'searchMatchesWithTitles', 'filterFoldersForSearch', 'projectSearchResults', 'runningAmong', 'uniqueSessions'],
  },
  // R21: the Sessions tab's list (the model, the buttons' actions, the ⋯ menu); the React tree is not part of it.
  'sidebar.js': {
    modules: ['views/sidebar/sessions/model', 'views/sidebar/sessions/actions', 'views/sidebar/sessions/menu'],
    names: [
      'isSessionRunning', 'slugId', 'folderId', 'processProjectSessions', 'archiveFolderSessions', 'hideWorktree', 'starIconSvg',
      'sessionStarColor', 'toggleSessionStar', 'sessionMoreMenuItems',
    ],
  },
  // R19: a session in a window of its own (session-window.js: SESSION_WINDOW, the reply holding during a replay, the relays
  // to the main window...) and the main window's side (session-window-host.js: popOutSession, the placeholder, Bring back...).
  // Their installs register the window.api listeners and the DOMContentLoaded replacements, with a window.
  'session-window.js': {
    modules: ['views/session-window/session-window'], names: [], globals: ['defineSessionWindowGlobals'], install: ['installSessionWindow'],
  },
  'session-window-host.js': {
    modules: ['views/session-window/host'], names: [], globals: ['defineSessionWindowHostGlobals'], install: ['installSessionWindowHost'],
  },
};

module.exports = { LEGACY };
