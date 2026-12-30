// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the Session Overview (overview.ts and its parts) reads and calls of the rest of the page, areas that import the
// page included: the one module that imports them for it. app/wire/sessions.ts gives it to the page (wireOverviewOuter).
// R23: it is what overview.ts read as page globals before.
import { clearNotifications, sessionEventTime } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, updateRunningIndicators } from '../../app/shell/running';
import { app, attentionSessions, el, openSessions, pageElement, pendingSessions, responseReadySessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { sessionStep } from '../../app/shortcuts/bindings';
import { fitAndScroll, platformIsMac, showSession, wrapShowSession } from '../../terminal/terminal-manager';
import { isSetAside } from '../../state/session-later';
import { pullRequestsOf } from '../../state/session-pull-requests';
import { openContextMenu, showContextMenu } from '../../ui/context-menu';
import { ICONS, PICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import { closeCommandPalette, commandPaletteOpenAt, openCommandPalette, openPromptImprover, promptImproverMade, sessionCanImprove, sessionHasCommandCatalog } from '../commands/page-calls';
import { gridCards, isTextEditingTarget } from '../grid/grid-view';
import { hideAllViewers } from '../plans/controller';
import { showProjectHome } from '../project-page/routing';
import { projectHelpers, projectsUi } from '../projects/helpers-island';
import { sessionMenuItems } from '../projects/menus-items';
import { launchChip, launchGroupOf } from '../projects/session-launches';
import { paintCardWindowButton, popOutSession, sessionWindowMenuItems, sessionWindowsHere } from '../session-window/host';
import { leaveProjectCards, refreshSessionsBar } from '../sessions-tab/sessions-tab';
import { listenOnBothWindows, queryAllInPage, queryInPage } from '../sidebar/owner-document';
import { sessionFolderLabel, sessionPinFilters, sessionStatusFilters } from '../sidebar/session-list';
import { isSessionRunning } from '../sidebar/sessions/model';
import { activeTaskView, leaveTaskLogView } from '../task-runner/task-runner';
import { drawOverviewClosedCard, focusOverviewClosedCard, overviewClosedCardOf, overviewExpanded, pruneOverviewClosedCards, unmountOverviewClosedCards } from './closed';
import { drawOverviewDock, dockInOverview, mountOverviewDock, overviewDockMenuItems, overviewDockPaneOf, overviewDockZoomedId, overviewSplitMenuItems, paintOverviewDock, pruneOverviewDock, toggleOverviewDockZoom, unmountOverviewDock } from './dock';
import { decorateOverviewGroupHeader } from './groups';
import { mountOverviewPan, resetOverviewPan, unmountOverviewPan } from './pan';
import { getOverviewSearch, overviewLeaveOutItems, overviewPanel, setOverviewSearch } from './panel';
import { OVERVIEW_PREFS_KEY, OVERVIEW_PROJECT_PREFS_KEY, buildOverview, createOverviewLifecycle, layoutGeometry, loadOverviewPrefs, normalizeOverviewPrefs, overviewFiltersActive, overviewPlaces, pageSlice, saveOverviewPrefs } from './session-overview-model';
import { bindOverviewOuter } from './overview-state';
import type { OverviewSession, TerminalEntry } from './overview-types';

/** What the page's parts read of the rest of the page, each when used: a test's world replaces what this module imports. */
const overviewOuter = {
  get activeTaskView() {
    return activeTaskView;
  },
  get app() {
    return app;
  },
  get attentionSessions() {
    return attentionSessions;
  },
  get buildOverview() {
    return buildOverview;
  },
  get clearNotifications() {
    return clearNotifications;
  },
  get closeCommandPalette() {
    return closeCommandPalette;
  },
  get commandPaletteOpenAt() {
    return commandPaletteOpenAt;
  },
  get confirmAndStopSession() {
    return confirmAndStopSession;
  },
  get createOverviewLifecycle() {
    return createOverviewLifecycle;
  },
  get decorateOverviewGroupHeader() {
    return decorateOverviewGroupHeader;
  },
  get dockInOverview() {
    return dockInOverview;
  },
  get drawOverviewClosedCard() {
    return drawOverviewClosedCard;
  },
  get drawOverviewDock() {
    return drawOverviewDock;
  },
  get el() {
    return el;
  },
  get fitAndScroll() {
    return fitAndScroll;
  },
  get focusOverviewClosedCard() {
    return focusOverviewClosedCard;
  },
  get formatDate() {
    return formatDate;
  },
  get getOverviewSearch() {
    return getOverviewSearch;
  },
  get gridCards() {
    return gridCards;
  },
  get hideAllViewers() {
    return hideAllViewers;
  },
  get ICONS() {
    return ICONS;
  },
  get isTextEditingTarget() {
    return isTextEditingTarget;
  },
  get isSessionRunning() {
    return isSessionRunning;
  },
  get isSetAside() {
    return isSetAside;
  },
  get launchChip() {
    return launchChip;
  },
  get launchGroupOf() {
    return launchGroupOf;
  },
  get layoutGeometry() {
    return layoutGeometry;
  },
  get leaveProjectCards() {
    return leaveProjectCards;
  },
  get listenOnBothWindows() {
    return listenOnBothWindows;
  },
  get loadOverviewPrefs() {
    return loadOverviewPrefs;
  },
  get loadProjects() {
    return loadProjects;
  },
  get normalizeOverviewPrefs() {
    return normalizeOverviewPrefs;
  },
  get openCommandPalette() {
    return openCommandPalette;
  },
  get openContextMenu() {
    return openContextMenu;
  },
  get openPromptImprover() {
    return openPromptImprover;
  },
  get openSessions(): Map<string, TerminalEntry> {
    return openSessions;
  },
  get overviewClosedCardOf() {
    return overviewClosedCardOf;
  },
  get overviewDockMenuItems() {
    return overviewDockMenuItems;
  },
  get overviewDockPaneOf() {
    return overviewDockPaneOf;
  },
  get overviewDockZoomedId() {
    return overviewDockZoomedId;
  },
  get overviewExpanded() {
    return overviewExpanded;
  },
  get overviewFiltersActive() {
    return overviewFiltersActive;
  },
  get overviewLeaveOutItems() {
    return overviewLeaveOutItems;
  },
  get overviewPanel() {
    return overviewPanel;
  },
  get overviewPlaces() {
    return overviewPlaces;
  },
  get OVERVIEW_PREFS_KEY() {
    return OVERVIEW_PREFS_KEY;
  },
  get OVERVIEW_PROJECT_PREFS_KEY() {
    return OVERVIEW_PROJECT_PREFS_KEY;
  },
  get overviewSplitMenuItems() {
    return overviewSplitMenuItems;
  },
  get pageElement() {
    return pageElement;
  },
  get pageSlice() {
    return pageSlice;
  },
  get paintCardWindowButton() {
    return paintCardWindowButton;
  },
  get paintOverviewDock() {
    return paintOverviewDock;
  },
  get pendingSessions(): Map<string, { restored?: boolean }> {
    return pendingSessions;
  },
  get PICONS() {
    return PICONS;
  },
  get platformIsMac() {
    return platformIsMac;
  },
  get popOutSession() {
    return popOutSession;
  },
  get projectHelpers() {
    return projectHelpers;
  },
  get projectsUi() {
    return projectsUi;
  },
  get promptImproverMade() {
    return promptImproverMade;
  },
  get pruneOverviewClosedCards() {
    return pruneOverviewClosedCards;
  },
  get pruneOverviewDock() {
    return pruneOverviewDock;
  },
  get pullRequestsOf() {
    return pullRequestsOf;
  },
  get queryAllInPage() {
    return queryAllInPage;
  },
  get queryInPage() {
    return queryInPage;
  },
  get refreshSessionsBar() {
    return refreshSessionsBar;
  },
  get responseReadySessions() {
    return responseReadySessions;
  },
  get sessionBusyState() {
    return sessionBusyState;
  },
  get sessionEventTime() {
    return sessionEventTime;
  },
  get resetOverviewPan() {
    return resetOverviewPan;
  },
  get saveOverviewPrefs() {
    return saveOverviewPrefs;
  },
  get sessionCanImprove() {
    return sessionCanImprove;
  },
  get sessionFolderLabel() {
    return sessionFolderLabel;
  },
  get sessionHasCommandCatalog() {
    return sessionHasCommandCatalog;
  },
  get sessionMap(): () => Map<string, OverviewSession> {
    return sessionMap;
  },
  get sessionMenuItems() {
    return sessionMenuItems;
  },
  get sessionPinFilters() {
    return sessionPinFilters;
  },
  get sessionStatusFilters() {
    return sessionStatusFilters;
  },
  get sessionStep() {
    return sessionStep;
  },
  get sessionWindowMenuItems() {
    return sessionWindowMenuItems;
  },
  get sessionWindowsHere() {
    return sessionWindowsHere;
  },
  get setActiveSession() {
    return setActiveSession;
  },
  get setOverviewSearch() {
    return setOverviewSearch;
  },
  get showContextMenu() {
    return showContextMenu;
  },
  get showProjectHome() {
    return showProjectHome;
  },
  get showSession() {
    return showSession;
  },
  get toggleOverviewDockZoom() {
    return toggleOverviewDockZoom;
  },
  get updateRunningIndicators() {
    return updateRunningIndicators;
  },
  get wrapShowSession() {
    return wrapShowSession;
  },
  // What overview.ts itself calls of them.
  get leaveTaskLogView() {
    return leaveTaskLogView;
  },
  get mountOverviewDock() {
    return mountOverviewDock;
  },
  get mountOverviewPan() {
    return mountOverviewPan;
  },
  get unmountOverviewClosedCards() {
    return unmountOverviewClosedCards;
  },
  get unmountOverviewDock() {
    return unmountOverviewDock;
  },
  get unmountOverviewPan() {
    return unmountOverviewPan;
  },
};
export type OverviewOuter = typeof overviewOuter;

/** Give the Overview's page and its parts what they read of the rest of the page. */
export function wireOverviewOuter(): void {
  bindOverviewOuter(overviewOuter);
}
