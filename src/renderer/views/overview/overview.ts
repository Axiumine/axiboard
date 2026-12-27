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
// overview-pages.ts and overview-draw.ts (a render's groups and cards),
// overview-card.ts, overview-focus.ts, overview-layout.ts and overview-keys.ts.
// They read the rest of the page through `outer` (overview-state.ts), filled
// here: this module alone imports areas that import it.
import type { OverviewContext } from './session-overview-model';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { clearNotifications, sessionEventTime } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, updateRunningIndicators } from '../../app/shell/running';
import {
  app, attentionSessions, el, openSessions, pageElement, pendingSessions, projectWindow, responseReadySessions, sessionBusyState, sessionMap,
  sessionWindow,
} from '../../app/shell/state';
import { sessionStep } from '../../app/shortcuts/bindings';
import { fitAndScroll, platformIsMac, showSession, wrapShowSession } from '../../terminal/terminal-manager';
import { isSetAside } from '../../state/session-later';
import { pullRequestsOf } from '../../state/session-pull-requests';
import { openContextMenu, showContextMenu } from '../../ui/context-menu';
import { ICONS, PICONS } from '../../ui/icons';
import { formatDate } from '../../ui/utils';
import {
  closeCommandPalette, commandPaletteOpenAt, openCommandPalette, openPromptImprover, promptImproverMade, sessionCanImprove,
  sessionHasCommandCatalog,
} from '../commands/page-calls';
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
import {
  drawOverviewClosedCard, focusOverviewClosedCard, overviewClosedCardOf, overviewExpanded, pruneOverviewClosedCards,
  unmountOverviewClosedCards,
} from './closed';
import {
  drawOverviewDock, dockInOverview, mountOverviewDock, overviewDockMenuItems, overviewDockPaneOf, overviewDockZoomedId,
  overviewSplitMenuItems, paintOverviewDock, pruneOverviewDock, toggleOverviewDockZoom, unmountOverviewDock,
} from './dock';
import { decorateOverviewGroupHeader } from './groups';
import { mountOverviewPan, resetOverviewPan, unmountOverviewPan } from './pan';
import { getOverviewSearch, overviewLeaveOutItems, overviewPanel, setOverviewSearch } from './panel';
import {
  OVERVIEW_PREFS_KEY, OVERVIEW_PROJECT_PREFS_KEY, buildOverview, createOverviewLifecycle, layoutGeometry, loadOverviewPrefs,
  normalizeOverviewPrefs, overviewFiltersActive, overviewPlaces, pageSlice, saveOverviewPrefs,
} from './session-overview-model';
import {
  ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope, setOverviewScope, mergeOverviewPrefs, resorts,
} from './overview-scope';
import {
  overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions, overviewAppliedPrefs,
  overviewFilterChips, drawOverviewHeader,
} from './overview-data';
import {
  drawOverviewCards, placeOverviewNode, overviewCurrentCard, paintOverviewGroupHeader, toggleOverviewGroup,
} from './overview-draw';
import {
  ensureOverviewCard, fillOverviewCardHeader, releaseOverviewCard, buildOverviewCard, overviewCardMenuItems,
} from './overview-card';
import {
  overviewHolderOf, selectOverviewCard, overviewFocus, toggleOverviewMaximize, overviewMaximizedId,
} from './overview-focus';
import { layoutSessionOverview } from './overview-layout';
import { onOverviewKeydown, navigateOverview, cycleOverview } from './overview-keys';
import {
  isSessionOverviewOpen, openSessionOverview, closeSessionOverview, overviewOwnsSessionsTab,
  reopenCoveredOverview, toggleSessionOverview, openSessionNormally, overviewAdopt,
  refreshSessionOverview, overviewLastResults, noteNewTerminals, scheduleOverviewRefresh, onAppRestored,
  onOverviewPageReady,
} from './overview-open';
import * as State from './overview-state';
import { currentLaunchIndex, openTerminals, outer, own, panel, part, vars } from './overview-state';
import { buildPage, dropPage, startPage, stopPage, watchPage } from './overview-mount';
import { layOutModel, rememberModel } from './overview-pages';
import type { DrawnGroup, OverviewSession, TerminalEntry } from './overview-types';

export type { OverviewMenuItem, OverviewSession, OverviewState } from './overview-types';
export {
  isSessionOverviewReady, isSessionOverviewOpen, openSessionOverview, closeSessionOverview, overviewOwnsSessionsTab,
  reopenCoveredOverview, overviewToggle, toggleSessionOverview, openSessionNormally, overviewAdopt,
  refreshSessionOverview, overviewLastResults, noteNewTerminals, scheduleOverviewRefresh, onAppRestored,
  onOverviewPageReady,
} from './overview-open';
export {
  ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope, setOverviewScope, mergeOverviewPrefs,
} from './overview-scope';
export {
  overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions, overviewAppliedPrefs,
  overviewFilterChips, drawOverviewHeader,
} from './overview-data';
export {
  drawOverviewCards, placeOverviewNode, overviewCurrentCard, paintOverviewGroupHeader, toggleOverviewGroup,
} from './overview-draw';
export {
  ensureOverviewCard, fillOverviewCardHeader, releaseOverviewCard, buildOverviewCard, overviewCardMenuItems,
} from './overview-card';
export {
  overviewHolderOf, selectOverviewCard, overviewFocus, toggleOverviewMaximize, overviewMaximizedId,
} from './overview-focus';
export { layoutSessionOverview } from './overview-layout';
export { onOverviewKeydown, navigateOverview, cycleOverview } from './overview-keys';

// Declared here, not listed: the classic tests' module shims (testing/module-shims.js) read `export const`.
export const OV_GAP = State.OV_GAP;
export const OV_GROUP_GAP = State.OV_GROUP_GAP;
export const OV_REFRESH_MS = State.OV_REFRESH_MS;
export const OV_MIN_CARD_HEIGHT = State.OV_MIN_CARD_HEIGHT;
export const OV_WORKTREE_PATH = State.OV_WORKTREE_PATH;
export const ovScopes = State.ovScopes;
export const OV_ICONS = State.OV_ICONS;
export const ovState = State.ovState;

/** What the page's parts read of the rest of the page, each when used: a test's world replaces what this module imports. */
const overviewOuter = {
  get activeTaskView() { return activeTaskView; },
  get app() { return app; },
  get clearNotifications() { return clearNotifications; },
  get closeCommandPalette() { return closeCommandPalette; },
  get commandPaletteOpenAt() { return commandPaletteOpenAt; },
  get confirmAndStopSession() { return confirmAndStopSession; },
  get createOverviewLifecycle() { return createOverviewLifecycle; },
  get dockInOverview() { return dockInOverview; },
  get drawOverviewClosedCard() { return drawOverviewClosedCard; },
  get el() { return el; },
  get fitAndScroll() { return fitAndScroll; },
  get focusOverviewClosedCard() { return focusOverviewClosedCard; },
  get formatDate() { return formatDate; },
  get getOverviewSearch() { return getOverviewSearch; },
  get gridCards() { return gridCards; },
  get hideAllViewers() { return hideAllViewers; },
  get ICONS() { return ICONS; },
  get isTextEditingTarget() { return isTextEditingTarget; },
  get launchChip() { return launchChip; },
  get layoutGeometry() { return layoutGeometry; },
  get leaveProjectCards() { return leaveProjectCards; },
  get listenOnBothWindows() { return listenOnBothWindows; },
  get loadOverviewPrefs() { return loadOverviewPrefs; },
  get loadProjects() { return loadProjects; },
  get openCommandPalette() { return openCommandPalette; },
  get openContextMenu() { return openContextMenu; },
  get openPromptImprover() { return openPromptImprover; },
  get openSessions(): Map<string, TerminalEntry> { return openSessions; },
  get overviewClosedCardOf() { return overviewClosedCardOf; },
  get overviewDockMenuItems() { return overviewDockMenuItems; },
  get overviewDockPaneOf() { return overviewDockPaneOf; },
  get overviewDockZoomedId() { return overviewDockZoomedId; },
  get overviewFiltersActive() { return overviewFiltersActive; },
  get overviewLeaveOutItems() { return overviewLeaveOutItems; },
  get overviewPanel() { return overviewPanel; },
  get overviewPlaces() { return overviewPlaces; },
  get OVERVIEW_PREFS_KEY() { return OVERVIEW_PREFS_KEY; },
  get OVERVIEW_PROJECT_PREFS_KEY() { return OVERVIEW_PROJECT_PREFS_KEY; },
  get overviewSplitMenuItems() { return overviewSplitMenuItems; },
  get pageElement() { return pageElement; },
  get pageSlice() { return pageSlice; },
  get paintCardWindowButton() { return paintCardWindowButton; },
  get paintOverviewDock() { return paintOverviewDock; },
  get pendingSessions(): Map<string, { restored?: boolean }> { return pendingSessions; },
  get PICONS() { return PICONS; },
  get platformIsMac() { return platformIsMac; },
  get popOutSession() { return popOutSession; },
  get projectHelpers() { return projectHelpers; },
  get projectsUi() { return projectsUi; },
  get promptImproverMade() { return promptImproverMade; },
  get pruneOverviewClosedCards() { return pruneOverviewClosedCards; },
  get pruneOverviewDock() { return pruneOverviewDock; },
  get queryAllInPage() { return queryAllInPage; },
  get queryInPage() { return queryInPage; },
  get refreshSessionsBar() { return refreshSessionsBar; },
  get sessionCanImprove() { return sessionCanImprove; },
  get sessionFolderLabel() { return sessionFolderLabel; },
  get sessionHasCommandCatalog() { return sessionHasCommandCatalog; },
  get sessionMap(): () => Map<string, OverviewSession> { return sessionMap; },
  get sessionMenuItems() { return sessionMenuItems; },
  get sessionPinFilters() { return sessionPinFilters; },
  get sessionStatusFilters() { return sessionStatusFilters; },
  get sessionStep() { return sessionStep; },
  get sessionWindowMenuItems() { return sessionWindowMenuItems; },
  get sessionWindowsHere() { return sessionWindowsHere; },
  get setActiveSession() { return setActiveSession; },
  get setOverviewSearch() { return setOverviewSearch; },
  get showContextMenu() { return showContextMenu; },
  get showProjectHome() { return showProjectHome; },
  get showSession() { return showSession; },
  get toggleOverviewDockZoom() { return toggleOverviewDockZoom; },
  get wrapShowSession() { return wrapShowSession; },
};
export type OverviewOuter = typeof overviewOuter;
Object.defineProperties(outer, Object.getOwnPropertyDescriptors(overviewOuter));

export function sessionOverviewUnavailable(): boolean {
  // A real window difference: the page opens in the main window only, never in a project window or a session window.
  return !!projectWindow() || !!sessionWindow();
}

/**
 * Change some choices: they are normalized, saved and drawn. A new filter, sort
 * or grouping puts the cards in its order from the first page, and so does
 * switching closed or archived sessions on: the page changes as a whole, and is
 * drawn in the sort's order (kept places would leave every card a filter lets
 * back in, and every closed card, after the ones already there).
 */
export function setOverviewPrefs(patch?: Record<string, unknown> | null): void {
  const before = own.ensureOverviewPrefs();
  let next = normalizeOverviewPrefs(own.mergeOverviewPrefs(before, patch));
  // A project's page holds its sessions only: no project to filter or group by.
  if (vars.scope) next = SessionViewModel.scopeView(next, { inProject: true });
  vars.prefs = next;
  saveOverviewPrefs(localStorage, next, own.overviewPrefsKey());
  if (next.layout.mode !== before.layout.mode) {
    ovState.page = 0;
    resetOverviewPan();
  }
  const resort = resorts(patch, before, next);
  if (resort) ovState.page = 0;
  own.refreshSessionOverview({ resort });
  // The Sessions tab's controls show the choice, wherever it was made (a filter chip's ×), and so does a project's bar.
  panel().refreshOverviewPanel?.();
  refreshSessionsBar();
}

export function turnOverviewPage(step: number): boolean {
  const page = Math.min(Math.max(0, ovState.page + step), ovState.pages - 1);
  if (page === ovState.page) return false;
  ovState.page = page;
  resetOverviewPan();
  own.renderSessionOverview();
  return true;
}

// ---- Mount and unmount ----

export function mountSessionOverview(): void {
  ovState.covered = false;
  leaveTaskLogView();
  const inProject = !!vars.scope;
  const { root, body, cardsEl } = buildPage(inProject);
  // The body is a tile layout: the docked sessions, and the cards as its last leaf.
  mountOverviewDock(body, cardsEl);
  watchPage(cardsEl);
  if (!inProject) mountOverviewPan(root);
  startPage();
}

/** `reason`: closeSessionOverview's. Another page that closes it on the Sessions tab covers it. */
export function unmountSessionOverview(reason?: unknown): void {
  ovState.covered = reason === 'page' && app.activeTab === 'sessions';
  stopPage();
  unmountOverviewClosedCards();
  unmountOverviewPan();
  // Every terminal goes back where the single view and the project pages look for it.
  for (const [entry, card] of ovState.cards) own.releaseOverviewCard(entry, card);
  unmountOverviewDock();
  // None is in view now, so neither is the single view's header: showSession puts it back.
  el('terminalHeader').style.display = 'none';
  dropPage();
  // Closed, the page is every session's again: the Sessions tab's panel reads its prefs.
  if (vars.scope) own.setOverviewScope(null);
  refreshSessionsBar();
}

// ---- What the model is given ----

/** The places of the last render, which a re-sort forgets. */
function keptPlaces(resort: boolean): Pick<OverviewContext<OverviewSession>, 'previousOrder' | 'previousGroups'> {
  if (resort) return {};
  const order = ovState.previousOrder ? { previousOrder: ovState.previousOrder } : {};
  const groups = ovState.previousGroups ? { previousGroups: ovState.previousGroups } : {};
  return { ...order, ...groups };
}

/** `docked`: the sessions docked beside the cards, which are no cards. */
export function overviewContext({ resort, docked = [] }: { resort: boolean; docked?: string[] }): OverviewContext<OverviewSession> {
  return {
    // A terminal still mounted is open, also behind its exit banner: the app keeps
    // a session that died (or failed to start) on screen so its error can be read.
    // It is not running, though.
    isOpen: id => openTerminals().has(id),
    isRunning: id => isSessionRunning(id) && !openTerminals().get(id)?.closed,
    needsInput: id => attentionSessions.has(id),
    isBusy: id => sessionBusyState.get(id) === true,
    isResponseReady: id => responseReadySessions.has(id),
    timeOf: session => sessionEventTime(session),
    folderOf: own.overviewFolderOf,
    projectOf: own.overviewProjectOf,
    launchGroupOf: session => launchGroupOf(session, currentLaunchIndex()),
    pullRequestsOf, isSetAside,
    // A project's Cards: no project to filter, group or sort by (SessionViewModel.scopeView).
    inProject: !!vars.scope,
    searchIds: getOverviewSearch()?.ids ?? null,
    leftOut: panel().overviewLeftOut ?? new Set<string>(),
    excludeIds: new Set(docked),
    // Sessions just launched: on top, whatever place the render before their terminal gave them.
    newIds: ovState.newIds,
    ...keptPlaces(resort),
    resort,
    // Groups showing every closed card ("+ N older", session-overview-closed.js).
    expanded: overviewExpanded,
    visibleCount: app.visibleSessionCount,
    maxAgeDays: app.sessionMaxAgeDays,
    now: Date.now(),
  };
}

// ---- Render ----

export function renderSessionOverview({ resort = false }: { resort?: boolean } = {}): void {
  if (!ovState.root) return;
  // Terminals made since the observer last ran; the moves below are this page's own.
  if (ovState.terminalsObserver) own.noteNewTerminals(ovState.terminalsObserver.takeRecords());
  const prefs = own.ensureOverviewPrefs();
  // The sessions no longer open leave the dock first: they come back as cards.
  const docked = pruneOverviewDock();
  const ctx = own.overviewContext({ resort, docked });
  const model = buildOverview(own.overviewSessions(), prefs, ctx);
  // On top now, they keep that place from here on, as every card does.
  ovState.newIds.clear();
  rememberModel(model);
  const layout = layOutModel(model, prefs);
  const { shown, grouped, carousels, paged } = layout;

  // The header counts every session on the page, the docked ones too; they are
  // no search results, so the results bar (ovState.results) leaves them out.
  const dockedRunning = docked.filter(id => ctx.isRunning(id)).length;
  ovState.layout = layout;
  own.drawOverviewHeader({ total: model.total + docked.length, running: model.running + dockedRunning }, paged);
  own.drawOverviewCards(shown, { grouped, carousels, prefs });
  // After the cards: a session just docked has left its card, one just undocked has its card.
  drawOverviewDock();
  own.layoutSessionOverview();
  // The moves above are this page's own, not news.
  ovState.terminalsObserver?.takeRecords();
  ovState.cardsObserver?.takeRecords();
  updateRunningIndicators();
  // "N results" and "Stop N running" follow every render, not only the panel's own.
  panel().refreshOverviewResults?.();
}

/** A group's element with its header, its list left empty. */
function newGroup(key: string): HTMLElement {
  const groupEl = document.createElement('div');
  groupEl.className = 'ov-group';
  groupEl.dataset.groupKey = key;
  const header = document.createElement('div');
  header.className = 'ov-group-header';
  header.addEventListener('click', () => own.toggleOverviewGroup(key));
  const list = document.createElement('div');
  list.className = 'ov-group-cards';
  groupEl.append(header, list);
  ovState.groupEls.set(key, groupEl);
  return groupEl;
}

export function ensureOverviewGroup(group: DrawnGroup, { grouped, collapsed }: { grouped: boolean; collapsed: boolean }): HTMLElement {
  const groupEl = ovState.groupEls.get(group.key) ?? newGroup(group.key);
  const header = part(groupEl, '.ov-group-header');
  header.hidden = !grouped;
  header.title = group.path || group.label;
  // Every session of the group, the ones behind "+ N older" too.
  const count = group.cards.reduce((n, card) => n + ('kind' in card ? card.count : 1), 0);
  own.paintOverviewGroupHeader(header, group.label, String(count));
  groupEl.classList.toggle('collapsed', collapsed);
  // A folder's or a project's + and ⋯ (session-overview-groups.js).
  decorateOverviewGroupHeader(header, group);
  return groupEl;
}

// ---- Cards ----

export function overviewHeaderButton(className: string, title: string, icon: string, onClick: (button: HTMLButtonElement) => void): HTMLButtonElement {
  const button = document.createElement('button');
  button.type = 'button';
  button.className = className;
  button.title = title;
  button.setAttribute('aria-label', title);
  button.innerHTML = icon;
  button.addEventListener('click', e => { e.stopPropagation(); onClick(button); });
  return button;
}

/** Every function the classic script declared, as the page global it was. */
const functions = {
  sessionOverviewUnavailable, ensureOverviewPrefs, overviewPrefsKey, overviewProjectScope, setOverviewScope,
  isSessionOverviewOpen, openSessionOverview, closeSessionOverview, overviewOwnsSessionsTab, reopenCoveredOverview,
  toggleSessionOverview, openSessionNormally, overviewAdopt, refreshSessionOverview, overviewLastResults,
  setOverviewPrefs, mergeOverviewPrefs, mountSessionOverview, unmountSessionOverview, noteNewTerminals,
  scheduleOverviewRefresh, overviewFolderLabel, overviewFolderOf, overviewProjectOf, overviewSessions,
  overviewContext, renderSessionOverview, drawOverviewHeader, overviewAppliedPrefs, overviewFilterChips,
  drawOverviewCards, placeOverviewNode, overviewCurrentCard, ensureOverviewGroup, toggleOverviewGroup,
  paintOverviewGroupHeader, ensureOverviewCard, fillOverviewCardHeader, releaseOverviewCard, overviewHeaderButton, buildOverviewCard,
  overviewCardMenuItems, overviewHolderOf, selectOverviewCard, overviewFocus, toggleOverviewMaximize,
  overviewMaximizedId, turnOverviewPage, layoutSessionOverview, onOverviewKeydown, navigateOverview, cycleOverview,
  onAppRestored,
};

export type OverviewCalls = typeof functions;
Object.assign(own, functions);

/** The constants and the state object the classic script declared. */
const constants = {
  OV_GAP, OV_GROUP_GAP, OV_REFRESH_MS, OV_MIN_CARD_HEIGHT, OV_ICONS, OV_WORKTREE_PATH, ovState, ovScopes,
};

interface PageVariable<T> {
  get(): T;
  set(value: T): void;
}
// What a test's world assigns is the variable's: its page names are declared with these types.
const variable = <T>(get: () => T, set: (value: T) => void): PageVariable<T> => ({ get, set });

/** The `let`s other scripts read and assign, as accessors bound to this module's variables. */
const variables: Record<string, PageVariable<unknown>> = {
  overviewPrefs: variable(() => vars.prefs, value => { vars.prefs = value; }),
  overviewScope: variable(() => vars.scope, value => { vars.scope = value; }),
  sessionOverviewReady: variable(() => vars.ready, value => { vars.ready = value; }),
  overviewLifecycle: variable(() => vars.lifecycle, value => { vars.lifecycle = value; }),
};

/** What the tests' page names publish (testing/page-names/views/overview/overview.ts): the functions, the table the calls between them go through, the constants and the variables. */
export const overviewPage = { functions, calls: own, constants, variables };

/** What session-overview.js did when it loaded: its DOMContentLoaded listener. */
export function installSessionOverview(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', onOverviewPageReady, { once: true });
}
