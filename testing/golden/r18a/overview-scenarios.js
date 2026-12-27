// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// @ts-check
'use strict';
// The Session Overview page itself (session-overview.js; later the TypeScript
// modules that replace it): open, close and toggle with 0, 1, 3 and 12 sessions,
// statuses, selection by click and by keys, Maximize, paging, filters, sort,
// groups and collapsed groups, sizes, a project's scope, the refresh timer,
// showSession while open and the DOMContentLoaded wrapping, onAppRestored, a
// terminal arriving or a session closing while open, the card menus, the
// header's buttons, closed cards and the dock beside the cards. Driven through
// the page's globals and the page's own buttons (overview-page.js), so the same
// scenarios run before and after each conversion (test/overview-golden.test.js).
// Goldens: testing/golden/r18a/__goldens__/overview-*.json.
//
// ORDERING PITFALLS for the converter (what the legacy file does that a module
// must keep; found by reading it and grepping the renderer for who reads it):
//
// 1. showSession is wrapped ONCE, on DOMContentLoaded, by this file:
//    `const original = window.showSession; window.showSession = function showSessionOverOverview(...)`.
//    Callers look it up by bare name when they call, so they get the wrapper.
//    Nobody else wraps it in the main window. In a project window
//    project-window.js replaces showSession (and openSession, selectSession,
//    launchNewSession, openRawTerminalSession) with runInMainWindow at ITS
//    DOMContentLoaded, and in a session window session-window.js wraps it (and
//    replaces navigateSession, launchNewSession, openRawTerminalSession) at its
//    own; this file does nothing in either (sessionOverviewUnavailable reads
//    PROJECT_WINDOW / SESSION_WINDOW, consts of those two scripts, by bare name
//    when called: they do not exist when an islands bundle installs, so never
//    read them at install). Today this file's listener is registered after both
//    of theirs (tag order 238 vs 215/216); an island installs BEFORE them, so
//    its listener would run FIRST. It must still leave a project or session
//    window's showSession alone (it returns before wrapping), and in the main
//    window `window.showSession` must already be published when the listener
//    runs (terminal-manager's install comes before: keep that order in
//    islands/index.tsx). ovState.originalShowSession keeps the original for
//    openSessionNormally (`(ovState.originalShowSession || showSession)(id)`).
//    The tile-view.ts DOMContentLoaded (installTileHeaderButtons) and the
//    panel's (onPageReady: showOverviewSidebar on the Sessions tab) are
//    independent of it; sessions-tab.js's (buildSessionsBar) runs after all of
//    them and reads ensureOverviewPrefs, so ensureOverviewPrefs() at
//    DOMContentLoaded must still happen before it (it runs even where the page
//    is unavailable: it only reads the saved choices).
// 2. Top-level `if (typeof document !== 'undefined')` registrations: only that
//    one DOMContentLoaded listener ({ once: true }). Nothing else runs at load:
//    the prefs (overviewPrefs) and the lifecycle (overviewLifecycle) are made
//    at first use because session-overview-model.js comes after this file in
//    the page; with the model in an island it is already there, but keep them
//    lazy (ensureOverviewPrefs, `overviewLifecycle ||=`): a test and
//    sessions-tab.js rely on `overviewPrefs` being null until first use.
// 3. Globals other scripts READ: ovState (session-overview-closed.js,
//    -pan.js, views/overview/panel.ts and dock.ts read ovState.root, .cards,
//    .adopted, .maximized, .page and assign ovState.page / .results / .adopted),
//    ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope,
//    sessionOverviewUnavailable, isSessionOverviewOpen, openSessionOverview,
//    closeSessionOverview, refreshSessionOverview, setOverviewPrefs,
//    overviewAppliedPrefs (sessions-tab.js, projects-view.js, app.js,
//    plans/controller.tsx, session-window-host.js, tile-view.ts), toggleSessionOverview
//    (grid-view.ts toggleGridView), reopenCoveredOverview (SettingsPanel.tsx,
//    task-manager/legacy.ts and controller.ts), onAppRestored (app.js),
//    overviewAdopt, fillOverviewCardHeader, overviewHeaderButton,
//    OV_WORKTREE_PATH (session-overview-closed.js, -groups.js), drawOverviewCards
//    (-pan.js wraps nothing but reads it), overviewCardMenuItems
//    (session-window-host.js, dock.ts), selectOverviewCard, overviewFocus,
//    toggleOverviewMaximize, scheduleOverviewRefresh (dock.ts), noteNewTerminals,
//    overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions,
//    overviewContext?, overviewLastResults (panel.ts), mountSessionOverview and
//    unmountSessionOverview (-pan.js). Every name the file declares at top level
//    (also the consts OV_GAP, OV_GROUP_GAP, OV_REFRESH_MS, OV_MIN_CARD_HEIGHT,
//    OV_ICONS, and the lets overviewPrefs, overviewScope, ovScopes,
//    sessionOverviewReady, overviewLifecycle) is a page global: publishValue for
//    functions and consts, publishVariable for the lets that others read or
//    assign (tests read overviewPrefs, overviewScope and overviewLifecycle).
// 4. Globals this file ASSIGNS that live elsewhere: overviewSearch and
//    overviewLeftOut / overviewSearchKept (the panel's: setOverviewScope swaps
//    them; overviewSearch is an accessor on window since the panel is a module),
//    projectsChangedWhileAway (app.js's let; openSessionNormally sets it false),
//    window.showSession, gridCards entries (grid-view.ts's Map: set, delete),
//    projectsUi.selectedProjectId. It calls with typeof guards (so a missing
//    one is skipped, not an error): leaveTaskLogView, jsonlViewer, mountOverviewPan,
//    unmountOverviewPan, resetOverviewPan, mountOverviewDock, unmountOverviewDock,
//    pruneOverviewDock, drawOverviewDock, paintOverviewDock, overviewDockPaneOf,
//    overviewDockZoomedId, toggleOverviewDockZoom, overviewDockMenuItems,
//    overviewSplitMenuItems, dockInOverview, drawOverviewClosedCard,
//    pruneOverviewClosedCards, unmountOverviewClosedCards, overviewClosedCardOf,
//    focusOverviewClosedCard, overviewExpanded, decorateOverviewGroupHeader,
//    overviewLeaveOutItems, keepInOverviewSearch, refreshOverviewResults,
//    refreshOverviewPanel, refreshSessionsBar, showOverviewNewSession,
//    leaveProjectCards, showProjectHome, loadProjects, popOutSession,
//    sessionWindowMenuItems, sessionMenuItems, sessionHasCommandCatalog,
//    sessionCanImprove, openCtxMenu, activeTaskView, projectRootLabel,
//    projectForSession, rememberProjectSession, saveProjectsUi. Their order of
//    calls inside a render is part of the goldens (log).
// 5. Closing: the lifecycle ignores close() while mounting (hideAllViewers calls
//    closeSessionOverview('page') back); app.js, hideViewerPanels (plans-memory-
//    view), hideProjectChrome (projects-view) and showStatsPage reach it
//    through closeSessionOverview, Settings, Folder settings and the Task
//    Manager through reopenCoveredOverview. unmount order: listeners, timer,
//    observers, closed cards, pan, cards released (terminals back to
//    #terminals), dock, header hidden, root removed, scope reset.
const { SCENARIOS, rect } = require('./overview-scenarios-base');
const { GOLDENS, legacyOverview } = require('./overview-page');

// Each module adds its scenarios to SCENARIOS, in this order.
require('./overview-scenarios-open');
require('./overview-scenarios-pages');
require('./overview-scenarios-events');

module.exports = { SCENARIOS, GOLDENS, legacyOverview, rect };
