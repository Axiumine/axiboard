// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Session Overview ---
// A page of its own in the main area, never under a project's header: every
// open session as a card holding its live terminal, laid out, filtered, sorted
// and grouped as overview.prefs.v1 says (session-overview-model.ts decides,
// this file draws). The terminal containers move into the cards while the page
// is open and go back to #terminals when it closes.
//
// This was the classic script session-overview.js (R18a). Its names are page globals only in the tests'
// worlds (testing/page-names/views/overview/overview.ts: the `let`s overviewPrefs, overviewScope,
// sessionOverviewReady and overviewLifecycle as accessors bound to this module's variables).
// installSessionOverview() registers what it did when the page was loaded: one DOMContentLoaded listener. The islands
// bundle runs before every classic script, so that listener is registered
// before project-window.js's and session-window.js's: it reads PROJECT_WINDOW
// and SESSION_WINDOW (consts of those scripts) when it runs, never at install,
// and leaves a project window's or a session window's showSession alone, as
// before.
//
// The rest of the page reaches it through imports: hideViewerPanels
// (views/plans/controller.tsx), hideProjectChrome (views/project-page/routing.ts)
// and showStatsPage (app/shell/tabs.ts) close it, toggleGridView (grid-view.ts)
// toggles it, and the shell (app/shell/init.ts) calls onAppRestored once the terminals
// are back after a start.
//
// Never in a project window or a session window: there the page does not open,
// showSession stays as it is and onAppRestored does nothing.
//
// The cards of closed sessions (with "Include closed", or during a search) and
// each group's "+ N older" card are closed.ts's (drawOverviewClosedCard and
// pruneOverviewClosedCards while drawing, overviewClosedCardOf and
// focusOverviewClosedCard for the keys, unmountOverviewClosedCards on close, and
// overviewExpanded for the model).
//
// The header's hand tool, which moves the cards with the mouse, is pan.ts's
// (mountOverviewPan, unmountOverviewPan and resetOverviewPan); the Sessions tab's
// page only.
//
// The + and ⋯ of a folder's or a project's group header are groups.ts's
// (decorateOverviewGroupHeader). A card's "Leave out of this search" is panel.ts's
// (overviewLeaveOutItems); a session started during a search joining its results
// (keepInOverviewSearch) and the results bar after each render
// (refreshOverviewResults) are its too (overviewPanel()).
//
// The sessions docked beside the cards are dock.ts's: the body is its tile layout
// (mountOverviewDock, unmountOverviewDock), each render prunes and draws it
// (pruneOverviewDock, drawOverviewDock), focus and Maximize reach its panes
// (overviewDockPaneOf, paintOverviewDock, toggleOverviewDockZoom,
// overviewDockZoomedId), and the menus take its items in place of the Session
// tab's splits (overviewDockMenuItems, overviewSplitMenuItems). A card's Split is
// its dockInOverview.
//
// What it imports is what it read as page globals before (R23): the model, the
// app's state (app/shell/state.ts), the shell, the session lists, the grid and
// the terminal manager. What other areas make at install it reads through their
// accessors, when a function runs (R23g): the project helpers (projectForSession,
// projectRootLabel, sessionTitle, rememberProjectSession, saveProjectsUi,
// currentLaunchIndex) and projectsUi, the command palette and the prompt improver
// (views/commands/page-calls.ts) and the open context menu. showSession is the
// terminal manager's chain, which a session window or the overview's own wrapper
// wraps (showSessionNow). The calls between this module's own functions go through
// `own` at call time, so one that a test replaced is the one that runs.
//
// Its parts: overview-scope.ts (choices and scope), overview-open.ts (opening,
// leaving, sessions shown from elsewhere), overview-mount.ts (the page's
// elements and observers), overview-data.ts (sessions, chips, header),
// overview-render.ts, overview-pages.ts and overview-draw.ts (a render's groups and cards),
// overview-card.ts, overview-focus.ts, overview-layout.ts and overview-keys.ts
// (overview-functions.ts and overview-variables.ts hold their page names).
// They read the rest of the page through `outer` (overview-state.ts), filled by
// overview-outer.ts: that module alone imports areas that import the page.
import { createElement } from 'react';
import { mountIsland } from '../../app/mount';
import { app, el, projectWindow, sessionWindow } from '../../app/shell/state';
import { Icon } from '../../ui/Icon';
import { onOverviewPageReady } from './overview-open';
import * as State from './overview-state';
import { own, vars, outer, bindOverviewCalls } from './overview-state';
import { buildPage, dropPage, startPage, stopPage, watchPage } from './overview-mount';
import { partFunctions } from './overview-functions';
import { constants, variables } from './overview-variables';

export type { OverviewMenuItem, OverviewSession, OverviewState } from './overview-types';
export {
  isSessionOverviewReady,
  isSessionOverviewOpen,
  openSessionOverview,
  closeSessionOverview,
  overviewOwnsSessionsTab,
  reopenCoveredOverview,
  overviewToggle,
  toggleSessionOverview,
  openSessionNormally,
  overviewAdopt,
  refreshSessionOverview,
  overviewLastResults,
  noteNewTerminals,
  scheduleOverviewRefresh,
  onAppRestored,
  onOverviewPageReady,
} from './overview-open';
export { ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope, setOverviewScope, mergeOverviewPrefs, setOverviewPrefs, turnOverviewPage } from './overview-scope';
export { overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions, overviewAppliedPrefs, drawOverviewHeader } from './overview-data';
export { placeOverviewNode, overviewCurrentCard } from './overview-draw';
export { fillOverviewCardHeader, releaseOverviewCard, overviewCardMenuItems } from './overview-card';
export { overviewHolderOf, selectOverviewCard, overviewFocus, toggleOverviewMaximize, overviewMaximizedId } from './overview-focus';
export { layoutSessionOverview } from './overview-layout';
export { overviewContext, renderSessionOverview } from './overview-render';
export { onOverviewKeydown, navigateOverview, cycleOverview } from './overview-keys';

// Declared here, not listed: the classic tests' module shims (testing/module-shims.js) read `export const`.
export const OV_REFRESH_MS = State.OV_REFRESH_MS;
export const OV_MIN_CARD_HEIGHT = State.OV_MIN_CARD_HEIGHT;
export const OV_WORKTREE_PATH = State.OV_WORKTREE_PATH;
export const ovScopes = State.ovScopes;
export const ovState = State.ovState;

export function sessionOverviewUnavailable(): boolean {
  // A real window difference: the page opens in the main window only, never in a project window or a session window.
  return !!projectWindow() || !!sessionWindow();
}

// ---- Mount and unmount ----

export function mountSessionOverview(): void {
  ovState.covered = false;
  outer.leaveTaskLogView();
  const inProject = !!vars.scope;
  const { root, body, cardsEl } = buildPage(inProject);
  // The body is a tile layout: the docked sessions, and the cards as its last leaf.
  outer.mountOverviewDock(body, cardsEl);
  watchPage(cardsEl);
  if (!inProject) outer.mountOverviewPan(root);
  startPage();
}

/** `reason`: closeSessionOverview's. Another page that closes it on the Sessions tab covers it. */
export function unmountSessionOverview(reason?: unknown): void {
  ovState.covered = reason === 'page' && app.activeTab === 'sessions';
  stopPage();
  outer.unmountOverviewClosedCards();
  outer.unmountOverviewPan();
  // Every terminal goes back where the single view and the project pages look for it.
  for (const [entry, card] of ovState.cards) own.releaseOverviewCard(entry, card);
  outer.unmountOverviewDock();
  // None is in view now, so neither is the single view's header: showSession puts it back.
  el('terminalHeader').style.display = 'none';
  dropPage();
  // Closed, the page is every session's again: the Sessions tab's panel reads its prefs.
  if (vars.scope) own.setOverviewScope(null);
  outer.refreshSessionsBar();
}

// ---- Cards ----

export function overviewHeaderButton(className: string, title: string, icon: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.title = title;
  button.setAttribute('aria-label', title);
  mountIsland(button, createElement(Icon, { svg: icon }), { sync: true });
  button.addEventListener('click', (e) => {
    e.stopPropagation();
    onClick(button);
  });
  return button;
}

/** Every function the classic script declared, as the page global it was. */
const functions = {
  ...partFunctions,
  sessionOverviewUnavailable,
  mountSessionOverview,
  unmountSessionOverview,
  overviewHeaderButton,
};

export type OverviewCalls = typeof functions;
bindOverviewCalls({ ...functions });

/** What the tests' page names publish (testing/page-names/views/overview/overview.ts): the functions, the table the calls between them go through, the constants and the variables. */
export const overviewPage = { functions, calls: own, constants, variables };

/** What session-overview.js did when it loaded: its DOMContentLoaded listener. */
export function installSessionOverview(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', onOverviewPageReady, { once: true });
}
