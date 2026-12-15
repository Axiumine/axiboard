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
// before. The page's elements the header, the group headers and a card's header
// and footer are drawn by OverviewParts.tsx (one React root on each element this
// file makes); the body, the cards, the groups' card lists and everything the
// dock, the closed cards, the hand tool and the group buttons add stay
// imperative.
//
// The rest of the page reaches it through imports: hideViewerPanels
// (views/plans/controller.tsx), hideProjectChrome (views/project-page/routing.ts)
// and showStatsPage (app/shell/tabs.ts) close it, toggleGridView (grid-view.ts)
// toggles it, and the shell (app/shell/init.ts) calls onAppRestored once the terminals
// are back after a start. showSession is wrapped on DOMContentLoaded, as the
// project window does: while the page is open, or another page covers it on
// the Sessions tab, a session shown from elsewhere opens "normally", in its
// project's Session tab. Settings, Folder settings and the Task Manager close
// back onto the page they covered (reopenCoveredOverview, one line in
// SettingsPanel.tsx closeSettingsViewer and the Task Manager's
// controller.ts).
//
// Never in a project window or a session window: there the page does not open,
// showSession stays as it is and onAppRestored does nothing.
//
// A project's Sessions tab opens the same page for its own sessions (Cards,
// sessions-tab.js): openSessionOverview({ projectId }). Then the page is drawn in
// #terminal-area under the project's header and the tab's bar, which stay; only
// the project's sessions are on it, with choices of their own
// (overview.prefs.project.v1, the same for every project, Place left out), and
// its search is its own. A session shown from elsewhere goes to its card when it
// has one here, and otherwise the tab goes back to its Split (leaveProjectCards).
// The page's own scope comes back whenever it closes.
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
import { createElement } from 'react';
import type {
  OverviewCard, OverviewContext, OverviewGroup, OverviewLifecycle, OverviewPrefs,
} from './session-overview-model';
import type { ViewSession } from '../../../../shared/src/session-view-model';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { mountIsland, unmountIsland } from '../../app/mount';
import { clearNotifications, sessionEventTime } from '../../app/shell/activity';
import { setActiveSession } from '../../app/shell/core';
import { loadProjects } from '../../app/shell/projects';
import { confirmAndStopSession, updateRunningIndicators } from '../../app/shell/running';
import {
  app, attentionSessions, el, openSessions, pendingSessions, projectWindow, responseReadySessions, sessionBusyState, sessionMap,
  sessionWindow,
} from '../../app/shell/state';
import { terminalRegistry } from '../../terminal/registry';
import { fitAndScroll, platformIsMac, showSession, wrapShowSession } from '../../terminal/terminal-manager';
import type { ShowSessionFn } from '../../terminal/terminal-manager';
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
import { popOutSession, sessionWindowMenuItems } from '../session-window/host';
import { leaveProjectCards, refreshSessionsBar } from '../sessions-tab/sessions-tab';
import { activeElementInPage, listenOnBothWindows, queryAllInPage, queryInPage } from '../sidebar/owner-document';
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
  OverviewCardFooter, OverviewCardHeader, OverviewGroupHeader, OverviewHeaderBar,
} from './OverviewParts';
import type { OverviewChip } from './OverviewParts';

// ---- Types ----

/** A session as the page knows it (the fields it reads). */
export interface OverviewSession extends ViewSession {
  projectPath?: string;
  slug?: string | null;
  squadName?: string;
  [key: string]: unknown;
}

/** An openSessions entry: the session's terminal. */
interface TerminalEntry {
  session: OverviewSession;
  element: HTMLElement;
  closed?: boolean;
  terminal: { focus(): void };
}

/** The "+ N older" card a group that holds some closed ones back ends with (session-overview-closed.js draws it). */
interface OlderCard {
  kind: 'older';
  groupKey: string;
  count: number;
  id?: undefined;
  live?: undefined;
}
type DrawnCard = OverviewCard<OverviewSession> | OlderCard;
const isOlderCard = (card: DrawnCard): card is OlderCard => (card as OlderCard).kind === 'older';
type DrawnGroup = Omit<OverviewGroup<OverviewSession>, 'cards'> & { cards: DrawnCard[] };
/** A group as shown on the page: its cards on this page, or collapsed (its header only). */
interface ShownGroup {
  group: DrawnGroup;
  cards: DrawnCard[];
  collapsed: boolean;
}
/** What the last render drew, for the layout pass. */
interface DrawnLayout {
  shown: ShownGroup[];
  grouped: boolean;
  carousels: boolean;
  paged: boolean;
}
interface OverviewResults {
  total: number;
  runningIds: string[];
}

type ShowSession = (sessionId: string | null, ...rest: unknown[]) => unknown;

/** The page's own state, read and written by the closed cards, the hand tool, the panel and the dock too. */
export interface OverviewState {
  root: HTMLElement | null; // #session-overview while open
  cardsEl: HTMLElement | null; // .ov-cards
  cards: Map<TerminalEntry, HTMLElement>; // terminal entry -> its card (an entry outlives a re-keyed id)
  groupEls: Map<string, HTMLElement>; // group key -> .ov-group
  entryByContainer: Map<Element, TerminalEntry>; // terminal container -> entry, for the resize observer
  page: number;
  pages: number;
  pageOf: Map<string, number>; // card id -> its page, from the last render
  order: string[]; // the drawn cards' ids, in order, every page
  previousOrder: Map<string, string[]> | null; // group key -> card ids of the last render (the model keeps places)
  previousGroups: string[] | undefined; // the group keys of the last render
  maximized: TerminalEntry | null; // the entry whose card fills the page
  adopted: Set<string>; // ids whose next showSession focuses them here (overviewAdopt)
  bornHere: WeakSet<TerminalEntry>; // entries whose terminal was made while the page was open
  newIds: Set<string>; // sessions launched while the page is open, until the render that puts them on top
  exit: { id: string; shown: boolean } | null; // while openSessionNormally opens the Projects tab
  covered: boolean; // another page closed this one on the Sessions tab (reopenCoveredOverview)
  layout: DrawnLayout | null; // what the last render drew, for the layout pass
  results: OverviewResults | null; // what the last render counted, for the search's results bar (overviewLastResults)
  originalShowSession: ShowSession | null;
  terminalsObserver: MutationObserver | null;
  cardsObserver: MutationObserver | null;
  resizeObserver: ResizeObserver | null;
  timer: ReturnType<typeof setInterval> | null;
  frame: number;
}

/** The scope of the page: every session's (null), or a project's. */
interface OverviewScope {
  projectId: string | null;
}

interface SavedScope {
  prefs?: OverviewPrefs | null;
  search?: OverviewSearch | null;
  leftOut?: string[];
  kept?: string[];
}
/** The search on the page (panel.ts): the query and the ids it found. */
interface OverviewSearch {
  query: string;
  ids: Set<string>;
}

interface MenuItem {
  label?: string;
  icon?: string;
  sep?: boolean;
  splitItem?: boolean;
  onClick?: () => unknown;
  [key: string]: unknown;
}
interface ProjectInfo { id: string; name: string }
type Choice = readonly [string, string];
type MovableParent = Element & { moveBefore?: (node: Node, ref: Node | null) => void };

// The app's open terminals, pending starts and sessions (app/shell/state.ts), typed with the fields this page reads.
const openTerminals = (): Map<string, TerminalEntry> => openSessions as unknown as Map<string, TerminalEntry>;
const pendingStarts = (): Map<string, { restored?: boolean }> => pendingSessions as unknown as Map<string, { restored?: boolean }>;
const knownSessions = (): Map<string, OverviewSession> => sessionMap() as unknown as Map<string, OverviewSession>;

// ---- What other areas make at install, read when a function runs ----

/** The project helpers (views/projects/helpers-island.ts) as this page calls them, typed with its sessions. */
interface PageHelpers {
  projectForSession(session: OverviewSession): { project: ProjectInfo } | null;
  projectRootLabel(projectPath: string): string | null;
  sessionTitle(session: OverviewSession): string;
  rememberProjectSession(projectId: string, sessionId: string): void;
  saveProjectsUi(): void;
  currentLaunchIndex(): unknown;
}
const helpers = (): PageHelpers => projectHelpers() as unknown as PageHelpers;
const sessionTitle = (session: OverviewSession): string => helpers().sessionTitle(session);
/** The panel's part of what the page does (panel.ts), read when used: a page without the panel has none of it (the dock's goldens). */
const panel = (): ReturnType<typeof overviewPanel> => overviewPanel();
const currentLaunchIndex = (): unknown => helpers().currentLaunchIndex();

// ---- Constants ----

export const OV_GAP = 14; // the cards' gap, as in session-overview.css and layoutGeometry
export const OV_GROUP_GAP = 8; // between a group's header and its cards, as in session-overview.css
export const OV_REFRESH_MS = 30000; // the cards' times move on
export const OV_MIN_CARD_HEIGHT = 120;

export const OV_ICONS = {
  split: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="4" width="18" height="16" rx="2"/><path d="M12 4v16"/></svg>',
  maximize: '<svg width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M15 3h6v6"/><path d="M9 21H3v-6"/><path d="M21 3l-7 7"/><path d="M3 21l7-7"/></svg>',
  stop: '<svg width="10" height="10" viewBox="0 0 12 12" fill="currentColor"><rect x="2" y="2" width="8" height="8" rx="1"/></svg>',
  openInProject: '<svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><rect width="20" height="14" x="2" y="7" rx="2"/><path d="M16 21V5a2 2 0 0 0-2-2h-4a2 2 0 0 0-2 2v16"/></svg>',
};

export const OV_WORKTREE_PATH = /^(.+?)\/\.claude\/worktrees\/([^/]+)\/?$/;

// ---- State ----

// The page's choices: layout, filters, sort and groups (the Sessions tab sets
// them). The model's script comes after this one's page position, so they are
// read on DOMContentLoaded, or at first use. The page variable overviewPrefs is
// an accessor bound to this one in the tests' page names.
let overviewPrefs: OverviewPrefs | null = null;
// The page's scope: null (every session: the Sessions tab), or { projectId } (a
// project's Sessions tab, its Cards). The prefs and the search of the scope not
// on screen wait in ovScopes.
let overviewScope: OverviewScope | null = null;
export const ovScopes: { key: string; saved: Record<string, SavedScope>; projectId: string | null } = {
  key: 'all', // the scope overviewPrefs and the search belong to now: 'all' or 'project'
  saved: {}, // the other scope's { prefs, search, leftOut, kept, projectId }
  projectId: null, // the project the 'project' search was made in
};
// Set by onAppRestored: until then the Sessions tab does not open the page, so a
// start does not draw cards before the terminals are back.
let sessionOverviewReady = false;

/** Whether the app's start is over (onAppRestored): until then the Sessions tab does not open the page. */
export function isSessionOverviewReady(): boolean {
  return sessionOverviewReady;
}
// Made at the first open, like the prefs (the model comes after this file).
let overviewLifecycle: OverviewLifecycle | null = null;

// The page's `.ov-header`, the element OverviewHeaderBar is rendered into, while the page is open.
let headerElement: HTMLElement | null = null;

// Stops the page's key listener (on this window and the sidebar's), while the page is open.
let stopOverviewKeys: (() => void) | null = null;

export const ovState: OverviewState = {
  root: null,
  cardsEl: null,
  cards: new Map(),
  groupEls: new Map(),
  entryByContainer: new Map(),
  page: 0,
  pages: 1,
  pageOf: new Map(),
  order: [],
  previousOrder: null,
  previousGroups: undefined,
  maximized: null,
  adopted: new Set(),
  bornHere: new WeakSet(),
  newIds: new Set(),
  exit: null,
  covered: false,
  layout: null,
  results: null,
  originalShowSession: null,
  terminalsObserver: null,
  cardsObserver: null,
  resizeObserver: null,
  timer: null,
  frame: 0,
};

export function sessionOverviewUnavailable(): boolean {
  // A real window difference: the page opens in the main window only, never in a project window or a session window.
  return !!projectWindow() || !!sessionWindow();
}

export function ensureOverviewPrefs(): OverviewPrefs {
  if (!overviewPrefs) overviewPrefs = loadOverviewPrefs(localStorage, own.overviewPrefsKey());
  return overviewPrefs;
}

/** Where the prefs of the scope on screen are kept. */
export function overviewPrefsKey(): string {
  return overviewScope ? OVERVIEW_PROJECT_PREFS_KEY : OVERVIEW_PREFS_KEY;
}

/** The project the page is limited to (a project's Sessions tab), or null. */
export function overviewProjectScope(): string | null {
  return overviewScope ? overviewScope.projectId : null;
}

/**
 * The page shows `scope` from now on: its prefs, and its search with what it
 * left out and kept, take the place of the other scope's, which wait. A
 * project's search does not follow the tab to another project.
 */
export function setOverviewScope(scope: OverviewScope | null): void {
  const key = scope ? 'project' : 'all';
  const projectId = scope ? scope.projectId : null;
  overviewScope = scope ? { projectId } : null;
  // The panel's search state (panel.ts): what it left out and kept; a page without the panel keeps none.
  const { overviewLeftOut, overviewSearchKept } = panel();
  const hasSearch = !!overviewLeftOut;
  if (key !== ovScopes.key) {
    ovScopes.saved[ovScopes.key] = {
      prefs: overviewPrefs,
      search: hasSearch ? getOverviewSearch() ?? null : null,
      leftOut: hasSearch ? [...overviewLeftOut] : [],
      kept: hasSearch ? [...overviewSearchKept] : [],
    };
    const next: SavedScope = ovScopes.saved[key] || {};
    ovScopes.key = key;
    overviewPrefs = next.prefs || null;
    if (hasSearch) {
      setOverviewSearch(next.search || null);
      overviewLeftOut.clear();
      overviewSearchKept.clear();
      for (const id of next.leftOut || []) overviewLeftOut.add(id);
      for (const id of next.kept || []) overviewSearchKept.add(id);
    }
    // Places kept for the other scope's cards mean nothing here.
    ovState.page = 0;
    ovState.previousOrder = null;
    ovState.previousGroups = undefined;
  }
  if (key === 'project' && ovScopes.projectId !== projectId) {
    if (ovScopes.projectId !== null && hasSearch) {
      setOverviewSearch(null);
      overviewLeftOut.clear();
      overviewSearchKept.clear();
    }
    ovScopes.projectId = projectId;
    ovState.page = 0;
    ovState.previousOrder = null;
    ovState.previousGroups = undefined;
  }
  own.ensureOverviewPrefs();
}

export function isSessionOverviewOpen(): boolean {
  return !!overviewLifecycle && overviewLifecycle.isOpen();
}

/**
 * Show the page: every session's, or with `scope` ({ projectId }) a project's
 * own in its Sessions tab. The page open on another scope closes first.
 * Opening every session's hides every other page, which asks it to close: the
 * lifecycle ignores that.
 */
export function openSessionOverview(scope: { projectId?: string | null } | null = null): void {
  if (own.sessionOverviewUnavailable()) return;
  const projectId = scope?.projectId || null;
  if (own.isSessionOverviewOpen()) {
    if (own.overviewProjectScope() === projectId) return;
    own.closeSessionOverview('scope');
  }
  own.setOverviewScope(projectId ? { projectId } : null);
  overviewLifecycle ||= createOverviewLifecycle({ mount: own.mountSessionOverview, unmount: own.unmountSessionOverview });
  overviewLifecycle.open();
}

/** `reason`: 'page' (another page took the main area), 'session' (a session opens normally). */
export function closeSessionOverview(reason?: unknown): void {
  overviewLifecycle?.close(reason);
}

/** The Sessions tab is on screen and this page is its own: the start is over, and this is the main window. */
export function overviewOwnsSessionsTab(): boolean {
  return sessionOverviewReady && app.activeTab === 'sessions' && !own.sessionOverviewUnavailable();
}

/**
 * Settings, Folder settings and the Task Manager open over the page, which
 * closes ('page'), and on Close restore what they think they covered: the
 * active session's terminal, which the page took. On the Sessions tab the page
 * comes back instead. True when it is open again: the viewer has nothing more
 * to restore. A task's log shown on the tab stays (the viewer restores it).
 */
export function reopenCoveredOverview(): boolean {
  const covered = ovState.covered;
  ovState.covered = false;
  if (!covered || own.isSessionOverviewOpen() || !own.overviewOwnsSessionsTab()) return false;
  if (activeTaskView()) return false;
  own.openSessionOverview();
  return own.isSessionOverviewOpen();
}

/** The Overview's toggle, for the grid's header: a page without the Overview has none (the grid's goldens). */
export function overviewToggle(): { toggleSessionOverview: typeof toggleSessionOverview } {
  return { toggleSessionOverview };
}

/** Cmd/Ctrl+Shift+G: open the focused session normally, or come to the page. */
export function toggleSessionOverview(): void {
  if (own.sessionOverviewUnavailable()) return;
  if (own.isSessionOverviewOpen()) {
    own.openSessionNormally(app.activeSessionId && openTerminals().has(app.activeSessionId) ? app.activeSessionId : null);
    return;
  }
  queryInPage<HTMLElement>('.sidebar-tab[data-tab="sessions"]')?.click();
  own.openSessionOverview();
}

/**
 * Leave the page the way every session opens from outside it: the Projects
 * tab, on the session's project and its Session tab. A session with no project
 * opens on its own, as it always did. Without a session, the tab's own page.
 *
 * Opening the tab shows what it remembers (showProjectHome), so it is pointed at
 * this session first, and no other session is shown on the way: showing one
 * would mark it seen and clear what it had to say.
 */
export function openSessionNormally(id: string | null): void {
  // A project's Cards: the session opens in the tab's Split, under the same header.
  if (overviewScope) {
    leaveProjectCards(overviewScope.projectId, id);
    return;
  }
  own.closeSessionOverview('session');
  const projectsTab = queryInPage<HTMLElement>('.sidebar-tab[data-tab="projects"]');
  if (!id) {
    const already = app.activeTab === 'projects';
    projectsTab?.click();
    if (already) showProjectHome();
    return;
  }
  const session = knownSessions().get(id) || openTerminals().get(id)?.session;
  const project = session ? own.overviewProjectOf(session) : null;
  if (project) {
    projectsUi().selectedProjectId = project.id;
    helpers().rememberProjectSession(project.id, id);
    helpers().saveProjectsUi();
  }
  // The tab would catch up on changes seen while away and show its page later,
  // past the guard below: catch up here instead.
  const away = !!app.projectsChangedWhileAway;
  if (away) app.projectsChangedWhileAway = false;
  const exit = { id, shown: false };
  ovState.exit = exit;
  try {
    projectsTab?.click();
  } finally {
    ovState.exit = null;
  }
  if (away) void loadProjects();
  if (!exit.shown) (ovState.originalShowSession || showSessionNow)(id);
}

/** showSession as the page has it now (a session window or the overview's own wrapper replaces it at run time). */
// showSession runs its chain (its owner's hook; this page wraps it in onOverviewPageReady).
const showSessionNow: ShowSession = (sessionId, ...rest) => showSession(sessionId as string, ...rest);

/** The next showSession of this id focuses its card here instead of leaving (a session resumed from the page). */
export function overviewAdopt(id: string | null | undefined): void {
  if (id) ovState.adopted.add(id);
}

export function refreshSessionOverview({ resort = false }: { resort?: boolean } = {}): void {
  if (!own.isSessionOverviewOpen()) return;
  own.renderSessionOverview({ resort });
}

/**
 * What the last render counted, for the search's results bar (the Sessions
 * tab): `total`, the sessions through the filters as the header counts them,
 * and `runningIds`, the running cards, which "Stop N running" stops. Null
 * while the page is closed.
 */
export function overviewLastResults(): OverviewResults | null {
  return ovState.results;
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
  let next = normalizeOverviewPrefs(own.mergeOverviewPrefs(overviewPrefs as OverviewPrefs, patch));
  // A project's page holds its sessions only: no project to filter or group by.
  if (overviewScope) next = SessionViewModel.scopeView(next, { inProject: true });
  overviewPrefs = next;
  saveOverviewPrefs(localStorage, next, own.overviewPrefsKey());
  if (next.layout.mode !== before.layout.mode) {
    ovState.page = 0;
    resetOverviewPan();
  }
  const switchedOn = (key: 'includeClosed' | 'showArchived'): boolean => !!next[key] && !before[key];
  const resort = !!patch && ('filters' in patch || 'sort' in patch || next.group.by !== before.group.by
    || switchedOn('includeClosed') || switchedOn('showArchived'));
  if (resort) ovState.page = 0;
  own.refreshSessionOverview({ resort });
  // The Sessions tab's controls show the choice, wherever it was made (a filter chip's ×), and so does a project's bar.
  panel().refreshOverviewPanel?.();
  refreshSessionsBar();
}

/** Prefs with a patch over them, one level deep (`dock` is a tree and is replaced whole). */
export function mergeOverviewPrefs(prefs: OverviewPrefs, patch?: Record<string, unknown> | null): Record<string, unknown> {
  const merged: Record<string, unknown> = { ...prefs };
  const current = prefs as unknown as Record<string, unknown>;
  for (const [key, value] of Object.entries(patch || {})) {
    const nested = key !== 'dock' && value && typeof value === 'object' && !Array.isArray(value)
      && current[key] && typeof current[key] === 'object';
    merged[key] = nested ? { ...(current[key] as object), ...(value as object) } : value;
  }
  return merged;
}

// ---- Mount and unmount ----

export function mountSessionOverview(): void {
  ovState.covered = false;
  leaveTaskLogView();
  const inProject = !!overviewScope;
  if (inProject) {
    // A project's Cards: its header, tabs and the tab's bar stay; the cards take
    // the place of the terminal area's own content (tiles.css, .sessions-cards).
    el('terminalArea').classList.add('sessions-cards');
    el('terminalArea').style.display = '';
    const jsonl = el('jsonlViewer');
    if (jsonl) jsonl.style.display = 'none';
  } else {
    // Reaches closeSessionOverview('page') through hideViewerPanels: ignored while mounting.
    hideAllViewers();
    el('terminalArea').style.display = 'none';
  }
  el('placeholder').style.display = 'none';

  const root = document.createElement('div');
  root.id = 'session-overview';
  const header = document.createElement('div');
  header.className = 'ov-header';
  const body = document.createElement('div');
  body.className = 'ov-body';
  const cardsEl = document.createElement('div');
  cardsEl.className = 'ov-cards';
  body.appendChild(cardsEl);
  root.append(header, body);
  headerElement = header;
  // The header's title, count, chips, pager and New session (OverviewParts.tsx): drawn again by every render.
  paintOverviewHeader(header, EMPTY_HEADER);
  root.classList.toggle('ov-in-project', inProject);
  (inProject ? el('terminalArea') : (document.getElementById('main') as HTMLElement)).appendChild(root);
  ovState.root = root;
  ovState.cardsEl = cardsEl;
  // The body is a tile layout: the docked sessions, and the cards as its last leaf.
  mountOverviewDock(root.querySelector('.ov-body') as HTMLElement, ovState.cardsEl);

  // New terminals get a card; a card whose session closed (destroySession) leaves its place.
  ovState.terminalsObserver = new MutationObserver(records => {
    if (own.noteNewTerminals(records)) own.refreshSessionOverview();
  });
  ovState.terminalsObserver.observe(el('terminalsEl'), { childList: true });
  ovState.cardsObserver = new MutationObserver(records => {
    if (records.some(r => [...r.removedNodes].some(n => (n as Element).classList?.contains('ov-card')))) own.scheduleOverviewRefresh();
  });
  // The page's size sets the cards' size; a card's size sets its terminal's.
  ovState.resizeObserver = new ResizeObserver(records => {
    for (const record of records) {
      if (record.target === ovState.cardsEl) { own.layoutSessionOverview(); continue; }
      const entry = ovState.entryByContainer.get(record.target);
      if (entry && record.contentRect.width > 0 && record.contentRect.height > 0) fitAndScroll(entry as never);
    }
  });
  ovState.resizeObserver.observe(ovState.cardsEl);
  if (!inProject) mountOverviewPan(root);
  ovState.timer = setInterval(() => own.refreshSessionOverview(), OV_REFRESH_MS);
  stopOverviewKeys?.();
  stopOverviewKeys = listenOnBothWindows('window', 'keydown', own.onOverviewKeydown as (event: Event) => void, { capture: true });

  own.renderSessionOverview();
  // The page that holds the session in focus.
  const page = ovState.pageOf.get(app.activeSessionId as string);
  if (page !== undefined && page !== ovState.page) {
    ovState.page = page;
    own.renderSessionOverview();
  }
  const focusId = app.activeSessionId;
  if (focusId && own.overviewHolderOf(focusId)?.isConnected) {
    requestAnimationFrame(() => {
      if (own.isSessionOverviewOpen() && app.activeSessionId === focusId) own.selectOverviewCard(focusId);
    });
  }
}

/** `reason`: closeSessionOverview's. Another page that closes it on the Sessions tab covers it. */
export function unmountSessionOverview(reason?: unknown): void {
  ovState.covered = reason === 'page' && app.activeTab === 'sessions';
  stopOverviewKeys?.();
  stopOverviewKeys = null;
  clearInterval(ovState.timer ?? undefined);
  ovState.timer = null;
  cancelAnimationFrame(ovState.frame);
  ovState.frame = 0;
  ovState.terminalsObserver?.disconnect();
  ovState.cardsObserver?.disconnect();
  ovState.resizeObserver?.disconnect();
  ovState.terminalsObserver = ovState.cardsObserver = ovState.resizeObserver = null;
  unmountOverviewClosedCards();
  unmountOverviewPan();
  // Every terminal goes back where the single view and the project pages look for it.
  for (const [entry, card] of ovState.cards) own.releaseOverviewCard(entry, card);
  unmountOverviewDock();
  // None is in view now, so neither is the single view's header: showSession puts it back.
  el('terminalHeader').style.display = 'none';
  ovState.cards.clear();
  // The header's and the groups' React roots go with their elements.
  if (headerElement) unmountIsland(headerElement, { sync: true });
  headerElement = null;
  for (const groupEl of ovState.groupEls.values()) {
    const groupHeader = groupEl.querySelector('.ov-group-header');
    if (groupHeader) unmountIsland(groupHeader, { sync: true });
  }
  ovState.groupEls.clear();
  ovState.entryByContainer.clear();
  ovState.root?.remove();
  ovState.root = ovState.cardsEl = null;
  ovState.maximized = null;
  ovState.adopted.clear();
  ovState.bornHere = new WeakSet();
  ovState.newIds.clear();
  ovState.layout = null;
  ovState.results = null;
  el('terminalArea').classList.remove('sessions-cards');
  // Closed, the page is every session's again: the Sessions tab's panel reads its prefs.
  if (overviewScope) own.setOverviewScope(null);
  refreshSessionsBar();
}

/**
 * Terminals made while the page is open (createTerminalEntry adds them to
 * #terminals); true when there are some. One made for a session launched just
 * now (pending, no PTY yet: not a resumed one, nor a terminal from an earlier
 * run) is new: the next render puts it on top of its group (newIds), and while
 * a search is on it is one of the results (keepInOverviewSearch, panel.ts), or
 * it would get no card.
 */
export function noteNewTerminals(records: MutationRecord[]): boolean {
  const added = records.flatMap(r => [...r.addedNodes]).filter(n => (n as Element).classList?.contains('terminal-container'));
  for (const entry of openTerminals().values()) {
    if (!added.includes(entry.element)) continue;
    ovState.bornHere.add(entry);
    const id = entry.session?.sessionId;
    const pending = id ? pendingStarts().get(id) : null;
    if (pending && !pending.restored && !app.activePtyIds.has(id)) {
      ovState.newIds.add(id);
      panel().keepInOverviewSearch?.(id);
    }
  }
  return added.length > 0;
}

export function scheduleOverviewRefresh(): void {
  if (ovState.frame) return;
  ovState.frame = requestAnimationFrame(() => {
    ovState.frame = 0;
    own.refreshSessionOverview();
  });
}

// ---- What the model is given ----

export function overviewFolderLabel(projectPath: string | null | undefined): string {
  if (!projectPath) return 'No folder';
  const rootLabel = typeof helpers().projectRootLabel === 'function' ? helpers().projectRootLabel(projectPath) : null; // a page without the project helpers' functions has none
  return sessionFolderLabel(projectPath, rootLabel) || projectPath;
}

/** A session's folder for grouping: a worktree is a group of its own, "folder · worktree name". */
export function overviewFolderOf(session: OverviewSession): { key: string; label: string } {
  const projectPath = session.projectPath || '';
  const worktree = projectPath.match(OV_WORKTREE_PATH);
  if (worktree) return { key: projectPath, label: `${own.overviewFolderLabel(worktree[1])} · worktree ${worktree[2]}` };
  return { key: projectPath, label: own.overviewFolderLabel(projectPath) };
}

export function overviewProjectOf(session: OverviewSession): { id: string; name: string } | null {
  const info = typeof helpers().projectForSession === 'function' ? helpers().projectForSession(session) : null;
  return info ? { id: info.project.id, name: info.project.name } : null;
}

/** Every session known, once: the folders' lists, and any open terminal they do not hold yet. */
export function overviewSessions(): OverviewSession[] {
  const seen = new Set<string>();
  const sessions: OverviewSession[] = [];
  const add = (session: OverviewSession | null | undefined): void => {
    if (!session?.sessionId || seen.has(session.sessionId)) return;
    seen.add(session.sessionId);
    sessions.push(session);
  };
  for (const folder of app.cachedAllProjects || []) for (const session of folder.sessions || []) add(session);
  for (const [id, entry] of openTerminals()) add(knownSessions().get(id) || entry.session);
  // A project's page: its sessions only.
  const projectId = own.overviewProjectScope();
  return projectId ? sessions.filter(session => own.overviewProjectOf(session)?.id === projectId) : sessions;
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
    launchGroupOf: session => launchGroupOf(session as never, currentLaunchIndex() as never),
    // A project's Cards: no project to filter, group or sort by (SessionViewModel.scopeView).
    inProject: !!overviewScope,
    searchIds: getOverviewSearch()?.ids ?? null,
    leftOut: panel().overviewLeftOut ?? new Set<string>(),
    excludeIds: new Set(docked),
    // Sessions just launched: on top, whatever place the render before their terminal gave them.
    newIds: ovState.newIds,
    previousOrder: resort ? undefined : ovState.previousOrder ?? undefined,
    previousGroups: resort ? undefined : ovState.previousGroups,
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
  // Places are kept for every card the model gave, drawn or not, held back or not.
  ovState.previousOrder = overviewPlaces(model.groups);
  ovState.previousGroups = model.groups.map(group => group.key);
  ovState.results = {
    total: model.total,
    runningIds: model.groups.flatMap(group => group.cards.filter(card => card.running).map(card => card.id)),
  };

  const grouped = prefs.group.by !== 'none';
  const carousels = grouped && prefs.group.display === 'carousels';
  const paged = prefs.layout.mode === 'grid-fit' && !carousels;
  const collapsed = new Set(grouped ? prefs.group.collapsed : []);
  // Live cards need their terminal. Closed cards, and a last "+ N older" card in
  // each group that holds some back, are drawn by session-overview-closed.js.
  const groups: DrawnGroup[] = model.groups
    .map((group): DrawnGroup => ({
      ...group,
      cards: [
        ...group.cards.filter(card => (card.live ? openTerminals().has(card.id) : true)),
        ...(group.older.length ? [{ kind: 'older' as const, groupKey: group.key, count: group.older.length }] : []),
      ],
    }))
    .filter(group => group.cards.length > 0);

  // Pages: the cards of open groups, in order, perPage at a time. A collapsed
  // group shows its header on the page its place falls on.
  const flat: DrawnCard[] = [];
  for (const group of groups) {
    if (!collapsed.has(group.key)) for (const card of group.cards) flat.push(card);
  }
  const perPage = prefs.layout.cols * prefs.layout.rows;
  ovState.pages = paged ? layoutGeometry(prefs.layout, { width: 1, height: 1, count: flat.length }).pages : 1;
  ovState.page = Math.min(Math.max(0, ovState.page), ovState.pages - 1);
  const onPage = new Set(paged ? pageSlice(flat, ovState.page, perPage) : flat);
  // A "+ N older" card takes a place on its page, but the keys never land on it.
  ovState.pageOf = new Map(flat.flatMap((card, i): [string, number][] => (card.id ? [[card.id, paged ? Math.floor(i / perPage) : 0]] : [])));
  ovState.order = flat.flatMap(card => (card.id ? [card.id] : []));

  const shown: ShownGroup[] = [];
  let index = 0;
  for (const group of groups) {
    if (collapsed.has(group.key)) {
      const groupPage = paged ? Math.min(Math.floor(index / perPage), ovState.pages - 1) : 0;
      if (groupPage === ovState.page) shown.push({ group, cards: [], collapsed: true });
      continue;
    }
    index += group.cards.length;
    const cards = group.cards.filter(card => onPage.has(card));
    if (cards.length) shown.push({ group, cards, collapsed: false });
  }

  // The header counts every session on the page, the docked ones too; they are
  // no search results, so the results bar (ovState.results) leaves them out.
  const dockedRunning = docked.filter(id => ctx.isRunning(id)).length;
  own.drawOverviewHeader({ total: model.total + docked.length, running: model.running + dockedRunning }, paged);
  own.drawOverviewCards(shown, { grouped, carousels, prefs });
  // After the cards: a session just docked has left its card, one just undocked has its card.
  drawOverviewDock();
  ovState.layout = { shown, grouped, carousels, paged };
  own.layoutSessionOverview();
  // The moves above are this page's own, not news.
  ovState.terminalsObserver?.takeRecords();
  ovState.cardsObserver?.takeRecords();
  updateRunningIndicators();
  // "N results" and "Stop N running" follow every render, not only the panel's own.
  panel().refreshOverviewResults?.();
}

/** `counts`: the sessions on the page (`total`) and those running (`running`). */
export function drawOverviewHeader(counts: { total: number; running: number }, paged: boolean): void {
  const header = ovState.root?.querySelector<HTMLElement>('.ov-header');
  if (!header) return;
  paintOverviewHeader(header, {
    count: `${counts.total} session${counts.total === 1 ? '' : 's'} · ${counts.running} running`,
    chips: own.overviewFilterChips().map(({ label, clear }) => ({ label, onClear: () => own.setOverviewPrefs({ filters: clear }) })),
    pagerHidden: !paged || ovState.pages <= 1,
    pageLabel: `${ovState.page + 1} / ${ovState.pages}`,
    prevDisabled: ovState.page === 0,
    nextDisabled: ovState.page >= ovState.pages - 1,
    // A project's page has the project header's New session, and the tab's name for a title.
    newHidden: typeof panel().showOverviewNewSession !== 'function' || !!overviewScope,
    titleHidden: !!overviewScope,
  });
}

/** What `.ov-header` shows: the page's header as the classic script's markup made it, before the first render. */
interface HeaderState {
  count: string;
  chips: OverviewChip[];
  pagerHidden: boolean;
  pageLabel: string;
  prevDisabled: boolean;
  nextDisabled: boolean;
  newHidden: boolean;
  titleHidden: boolean;
}
const EMPTY_HEADER: HeaderState = {
  count: '', chips: [], pagerHidden: true, pageLabel: '', prevDisabled: false, nextDisabled: false, newHidden: true, titleHidden: false,
};

/** Draws OverviewHeaderBar into `header` (before its callers read the DOM: synchronously). */
function paintOverviewHeader(header: HTMLElement, state: HeaderState): void {
  mountIsland(header, createElement(OverviewHeaderBar, {
    ...state,
    onPrev: () => { own.turnOverviewPage(-1); },
    onNext: () => { own.turnOverviewPage(1); },
    onNew: button => { panel().showOverviewNewSession?.(button); },
  }), { sync: true });
}

/**
 * The choices as the page on screen applies them: in a project's Cards a folder
 * that is none of the project's (chosen in another one) filters nothing.
 */
export function overviewAppliedPrefs(): OverviewPrefs {
  const prefs = own.ensureOverviewPrefs();
  if (!overviewScope) return prefs;
  const folderKeys = new Set(own.overviewSessions().map(session => own.overviewFolderOf(session).key));
  return SessionViewModel.scopeView(prefs, { inProject: true, folderKeys });
}

/** The filters that hide sessions, as chips: a label, and the filter values that take each one off. */
export function overviewFilterChips(): { label: string; clear: Record<string, unknown> }[] {
  const f = own.overviewAppliedPrefs().filters;
  const labelIn = (list: readonly Choice[], value: string): string => (list.find(([key]) => key === value) || [])[1] || value;
  const chips: { label: string; clear: Record<string, unknown> }[] = [];
  if (f.status !== 'all') chips.push({ label: labelIn(sessionStatusFilters(), f.status), clear: { status: 'all' } });
  if (f.pinned !== 'all') chips.push({ label: labelIn(sessionPinFilters(), f.pinned), clear: { pinned: 'all' } });
  for (const cli of f.clis) {
    chips.push({ label: SessionViewModel.CLI_LABELS[cli] || cli, clear: { clis: f.clis.filter(c => c !== cli) } });
  }
  if (f.period !== 'any') chips.push({ label: labelIn(SessionViewModel.PERIODS, f.period), clear: { period: 'any' } });
  if (f.place) {
    const place = f.place;
    const label = place.kind === 'folder'
      ? own.overviewFolderLabel(place.path)
      : ((app.cachedProjectTreeAll as unknown as { projects?: ProjectInfo[] } | undefined)?.projects || []).find(p => p.id === place.id)?.name || 'Project';
    chips.push({ label, clear: { place: null } });
  }
  return chips;
}

export function drawOverviewCards(
  shown: ShownGroup[],
  { grouped, carousels, prefs }: { grouped: boolean; carousels: boolean; prefs: OverviewPrefs },
): void {
  const cardsEl = ovState.cardsEl as HTMLElement;
  const mode = prefs.layout.mode;
  // Layouts that scroll across lay their groups side by side, as Down carousels do.
  const across = carousels ? prefs.group.axis === 'down' : (mode === 'grid-across' || mode === 'columns');
  cardsEl.className = [
    'ov-cards', `ov-layout-${mode}`,
    grouped ? 'ov-grouped' : '',
    carousels ? `ov-carousels ov-axis-${prefs.group.axis} ${prefs.group.fit ? 'ov-fit' : 'ov-scroll'}` : '',
    across ? 'ov-flow-across' : 'ov-flow-down',
  ].filter(Boolean).join(' ');

  // What has the keys: a card's terminal (or a closed card) keeps them through the moves below.
  const focused = activeElementInPage() as HTMLElement | null;
  const hadFocus = !!focused && focused !== cardsEl && cardsEl.contains(focused);
  const used = new Set<HTMLElement>();
  const groupEls: HTMLElement[] = [];
  for (const { group, cards, collapsed } of shown) {
    const groupEl = own.ensureOverviewGroup(group, { grouped, collapsed });
    groupEls.push(groupEl);
    const list = groupEl.querySelector('.ov-group-cards') as HTMLElement;
    const els = cards.map(card => (card.live ? own.ensureOverviewCard(card, prefs) : drawOverviewClosedCard(card as never, prefs)));
    // The cards that left go first, so the ones that stay are not moved past
    // them: a resumed session's live card takes its closed card's place.
    const kept = new Set<Element>(els);
    for (const child of [...list.children]) if (!kept.has(child)) child.remove();
    els.forEach((cardEl, i) => {
      used.add(cardEl);
      if (list.children[i] !== cardEl) own.placeOverviewNode(list, cardEl, list.children[i] || null);
    });
    ovState.cardsObserver?.observe(list, { childList: true });
  }
  // Groups in order. The ones gone off the page go first, as cards do: the
  // groups after them are not moved.
  const keptGroups = new Set<Element>(groupEls);
  for (const child of [...cardsEl.children]) if (!keptGroups.has(child)) child.remove();
  groupEls.forEach((groupEl, i) => {
    if (cardsEl.children[i] !== groupEl) own.placeOverviewNode(cardsEl, groupEl, cardsEl.children[i] || null);
  });
  for (const [key, groupEl] of ovState.groupEls) {
    if (groupEl.isConnected) continue;
    // A group gone off the page takes its header's React root with it.
    const gone = groupEl.querySelector('.ov-group-header');
    if (gone) unmountIsland(gone, { sync: true });
    ovState.groupEls.delete(key);
  }
  if (shown.length === 0) {
    const empty = document.createElement('div');
    empty.className = 'ov-empty';
    // A search shows closed sessions too.
    const searching = !!getOverviewSearch();
    const applied = own.overviewAppliedPrefs();
    const closedToo = SessionViewModel.includesClosed(applied) || searching;
    if (searching) empty.textContent = 'No session matches the search.';
    else if (overviewFiltersActive(applied)) empty.textContent = `No ${closedToo ? '' : 'open '}session matches the filters.`;
    else empty.textContent = closedToo ? 'No sessions.' : 'No open sessions.';
    cardsEl.appendChild(empty);
  }

  // Cards not drawn now give their terminal back to #terminals.
  for (const [entry, card] of [...ovState.cards]) {
    if (used.has(card)) continue;
    own.releaseOverviewCard(entry, card);
    ovState.cards.delete(entry);
  }
  pruneOverviewClosedCards(used);
  if (ovState.maximized && !ovState.cards.has(ovState.maximized)) ovState.maximized = null;
  // Where moveBefore is missing, a moved card lost the keys: they go back to it, if it is still on the page.
  if (hadFocus && focused && cardsEl.contains(focused) && activeElementInPage() !== focused) focused.focus({ preventScroll: true });
  const current = own.overviewCurrentCard();
  for (const card of ovState.cards.values()) card.classList.toggle('focused', card === current);
}

/**
 * Puts `node` before `ref` in `parent`. A node already on the page moves with
 * moveBefore, which keeps the keyboard focus inside it; insertBefore blurs it,
 * and what the user types into a card's terminal would go nowhere.
 */
export function placeOverviewNode(parent: Element, node: Element, ref: Element | null): void {
  const movable = parent as MovableParent;
  if (typeof movable.moveBefore === 'function' && node.isConnected && parent.isConnected) {
    try {
      movable.moveBefore(node, ref);
      return;
    } catch {
      // Not movable that way (another document, say): insertBefore does it.
    }
  }
  parent.insertBefore(node, ref);
}

/** The card the keys move from: the one holding the keyboard focus (a closed card can), else the session in focus's. */
export function overviewCurrentCard(): HTMLElement | undefined {
  const held = activeElementInPage()?.closest?.('.ov-card') as HTMLElement | null | undefined;
  if (held && ovState.root?.contains(held)) return held;
  return gridCards().get(app.activeSessionId as string);
}

export function ensureOverviewGroup(group: DrawnGroup, { grouped, collapsed }: { grouped: boolean; collapsed: boolean }): HTMLElement {
  let groupEl = ovState.groupEls.get(group.key);
  if (!groupEl) {
    groupEl = document.createElement('div');
    groupEl.className = 'ov-group';
    groupEl.dataset.groupKey = group.key;
    const header = document.createElement('div');
    header.className = 'ov-group-header';
    header.addEventListener('click', () => own.toggleOverviewGroup(group.key));
    const list = document.createElement('div');
    list.className = 'ov-group-cards';
    groupEl.append(header, list);
    ovState.groupEls.set(group.key, groupEl);
  }
  const header = groupEl.querySelector('.ov-group-header') as HTMLElement;
  header.hidden = !grouped;
  header.title = group.path || group.label;
  // Every session of the group, the ones behind "+ N older" too.
  const count = group.cards.reduce((n, card) => n + (isOlderCard(card) ? card.count : 1), 0);
  own.paintOverviewGroupHeader(header, group.label, String(count));
  groupEl.classList.toggle('collapsed', collapsed);
  // A folder's or a project's + and ⋯ (session-overview-groups.js).
  decorateOverviewGroupHeader(header, group);
  return groupEl;
}

/** A group header's arrow, name and count: OverviewGroupHeader rendered into the header element. */
export function paintOverviewGroupHeader(header: HTMLElement, name: string, count: string): void {
  mountIsland(header, createElement(OverviewGroupHeader, { name, count }), { sync: true });
}

export function toggleOverviewGroup(key: string): void {
  const collapsed = own.ensureOverviewPrefs().group.collapsed;
  own.setOverviewPrefs({ group: { collapsed: collapsed.includes(key) ? collapsed.filter(k => k !== key) : [...collapsed, key] } });
}

// ---- Cards ----

export function ensureOverviewCard(card: OverviewCard<OverviewSession>, prefs: OverviewPrefs): HTMLElement {
  const entry = openTerminals().get(card.id) as TerminalEntry;
  let cardEl = ovState.cards.get(entry);
  if (!cardEl) {
    cardEl = own.buildOverviewCard(entry);
    ovState.cards.set(entry, cardEl);
  }
  // A re-keyed session (Codex, a fork) keeps its entry and card under its new id.
  if (cardEl.dataset.sessionId !== card.id) {
    const oldId = cardEl.dataset.sessionId as string;
    if (gridCards().get(oldId) === cardEl) gridCards().delete(oldId);
    cardEl.dataset.sessionId = card.id;
    const improve = cardEl.querySelector<HTMLElement>('.grid-card-improve-btn');
    if (improve) improve.dataset.sessionId = card.id;
  }
  // In gridCards, the running dot, Stop, Improve and destroySession keep it up to date.
  gridCards().set(card.id, cardEl);
  const container = entry.element;
  if (container.parentNode !== cardEl) {
    container.classList.remove('visible');
    container.classList.add('ov-mode');
    // Through TerminalRegistry, before the footer; the card's ResizeObserver and this fitAndScroll fit it.
    terminalRegistry.adopt(card.id, cardEl, { before: cardEl.querySelector('.grid-card-footer'), fit: false });
    ovState.entryByContainer.set(container, entry);
    ovState.resizeObserver?.observe(container);
    fitAndScroll(entry as never);
  }

  const session = card.session;
  own.fillOverviewCardHeader(cardEl, session, prefs);
  const footer = cardEl.querySelector('.grid-card-footer') as HTMLElement;
  footer.children[1].textContent = formatDate(new Date((card.sortTime || session.modified) as string | number));
  return cardEl;
}

/** A card's name and chips: its folder, and its project unless the groups are projects or it reads as the folder. Closed cards too. */
export function fillOverviewCardHeader(cardEl: Element, session: OverviewSession, prefs: OverviewPrefs): void {
  (cardEl.querySelector('.grid-card-name') as HTMLElement).textContent = sessionTitle(session);
  const folder = cardEl.querySelector('.ov-chip-folder') as HTMLElement;
  folder.textContent = own.overviewFolderOf(session).label;
  folder.title = session.projectPath || '';
  const project = own.overviewProjectOf(session);
  const projectChip = cardEl.querySelector('.ov-chip-project') as HTMLElement;
  projectChip.textContent = project?.name || '';
  // Not on a project's own page, nor when the groups are projects or it reads as the folder.
  projectChip.hidden = !project || !!overviewScope || prefs.group.by === 'project' || project.name === folder.textContent;
  // Who launched it, or how many it launched (session-launches.js).
  const launch = cardEl.querySelector('.ov-chip-launch') as HTMLElement;
  const chip = launchChip(session as never, currentLaunchIndex() as never);
  launch.textContent = chip?.text || '';
  launch.title = chip?.title || '';
  launch.hidden = !chip;
}

/** Back to #terminals, out of view: no ov-mode, no visible. */
export function releaseOverviewCard(entry: TerminalEntry, card: HTMLElement): void {
  const container = entry.element;
  ovState.resizeObserver?.unobserve(container);
  ovState.entryByContainer.delete(container);
  if (container.parentNode === card) {
    container.classList.remove('ov-mode', 'visible');
    terminalRegistry.giveBack(container, card, { to: el('terminalsEl') });
  }
  if (gridCards().get(card.dataset.sessionId as string) === card) gridCards().delete(card.dataset.sessionId as string);
  // The React roots of the card's header and footer go with it (the terminal is no child of either).
  for (const part of [...(card.children ?? [])]) {
    if (part.classList.contains('grid-card-header') || part.classList.contains('grid-card-footer')) unmountIsland(part, { sync: true });
  }
  card.remove();
  if (ovState.maximized === entry) ovState.maximized = null;
}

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

/**
 * A card with the grid view's classes and buttons (grid-view.ts wrapInGridCard),
 * so the code that updates those finds it, and the overview's own: Open in new
 * window and Split (shown once their tasks provide them), Maximize and ⋯. The
 * header's and the footer's elements are OverviewParts.tsx's, drawn once.
 */
export function buildOverviewCard(entry: TerminalEntry): HTMLElement {
  const idOf = (): string => entry.session.sessionId;
  const sessionOf = (): OverviewSession => knownSessions().get(idOf()) || entry.session;
  const session = sessionOf();

  const card = document.createElement('div');
  card.className = 'grid-card ov-card';
  card.dataset.sessionId = idOf();

  const header = document.createElement('div');
  header.className = 'grid-card-header ov-card-header';
  const footer = document.createElement('div');
  footer.className = 'grid-card-footer';

  // The session's Commands palette (command-catalog-view.js) and the prompt improver.
  const hasCommands = sessionHasCommandCatalog(session);
  const hasImprove = promptImproverMade() && session.type !== 'terminal';
  mountIsland(header, createElement(OverviewCardHeader, {
    sessionId: idOf(),
    icons: { split: OV_ICONS.split, maximize: OV_ICONS.maximize, stop: OV_ICONS.stop, more: PICONS.dots(12) },
    commandsIcon: hasCommands ? ICONS.commands(12) : null,
    improve: hasImprove ? { icon: ICONS.sparkle(12), visible: sessionCanImprove(session) } : null,
    running: app.activePtyIds.has(idOf()),
    popOutHidden: false,
    splitHidden: false,
    popOutIcon: ICONS.popOut(12),
    onCommands: button => {
      if (commandPaletteOpenAt(button)) { closeCommandPalette(); return; }
      own.selectOverviewCard(idOf());
      openCommandPalette({ anchor: button });
    },
    onImprove: button => {
      own.selectOverviewCard(idOf());
      openPromptImprover({ anchor: button });
    },
    onPopOut: () => {
      popOutSession(idOf());
    },
    onSplit: () => {
      dockInOverview(idOf());
    },
    onMaximize: () => own.toggleOverviewMaximize(idOf()),
    onStop: () => confirmAndStopSession(idOf()),
    onMore: button => {
      showContextMenu(own.overviewCardMenuItems(sessionOf()), { anchor: button });
    },
  }), { sync: true });
  mountIsland(footer, createElement(OverviewCardFooter), { sync: true });
  card.append(header, footer);

  // A click on the header or footer focuses the session; keep the terminal's focus over the click's.
  const focusOnPress = (e: MouseEvent): void => {
    if (e.button !== 0 || (e.target as Element).closest('button')) return;
    e.preventDefault();
    own.selectOverviewCard(idOf());
  };
  header.addEventListener('mousedown', focusOnPress);
  footer.addEventListener('mousedown', focusOnPress);
  header.addEventListener('dblclick', e => {
    if ((e.target as Element).closest('button')) return;
    own.openSessionNormally(idOf());
  });
  header.addEventListener('contextmenu', e => {
    e.preventDefault();
    showContextMenu(own.overviewCardMenuItems(sessionOf()), { x: e.clientX, y: e.clientY });
  });
  // Typing into a card's terminal makes it the session in focus.
  card.addEventListener('focusin', e => {
    if ((e.target as Element).classList?.contains('xterm-helper-textarea') && app.activeSessionId !== idOf()) {
      own.selectOverviewCard(idOf(), { focusTerminal: false });
    }
  });
  return card;
}

/**
 * The menu of a card (right click on its header, and ⋯), and of a docked
 * session's pane (with Remove from split); during a search a card's ends with
 * "Leave out of this search" (a docked session is no result). The Session
 * tab's splits are not the page's: its own take their place (a card's Split
 * docks it, dock.ts). Open in new window, or Show window and Bring back, are
 * session-window-host.js's.
 */
export function overviewCardMenuItems(session: OverviewSession | null | undefined): MenuItem[] {
  const id = session?.sessionId;
  if (!session || !id) return [];
  const dockItems = overviewDockMenuItems(session as never) as MenuItem[];
  const docked = dockItems.length > 0;
  return [
    { label: overviewScope ? 'Show in Split' : 'Open in project', icon: OV_ICONS.openInProject, onClick: () => own.openSessionNormally(id) },
    { label: 'Maximize', icon: OV_ICONS.maximize, onClick: () => own.toggleOverviewMaximize(id) },
    ...(sessionWindowMenuItems(session as never) as MenuItem[]),
    ...dockItems,
    { sep: true },
    ...(overviewSplitMenuItems(session as never) as MenuItem[]),
    ...(sessionMenuItems(session as never) as MenuItem[]).filter(item => !item.splitItem),
    ...(!docked ? (overviewLeaveOutItems([id]) as MenuItem[]) : []),
  ];
}

// ---- Focus, Maximize, pages ----

/** What holds session `id` on the page: its card, or its pane beside the cards (dock.ts). */
export function overviewHolderOf(id: string): HTMLElement | null {
  return gridCards().get(id) || overviewDockPaneOf(id) || null;
}

/** Make a card, or a docked session's pane, the session in focus without leaving the page. */
export function selectOverviewCard(id: string | null | undefined, { focusTerminal = true }: { focusTerminal?: boolean } = {}): void {
  const card = id ? own.overviewHolderOf(id) : null;
  if (!id || !card || !ovState.root?.contains(card)) return;
  setActiveSession(id);
  clearNotifications(id);
  queryAllInPage('.session-item.active').forEach(item => item.classList.remove('active'));
  queryInPage(`.session-item[data-session-id="${CSS.escape(id)}"]`)?.classList.add('active');
  for (const other of ovState.cards.values()) other.classList.toggle('focused', other === card);
  paintOverviewDock();
  if (!ovState.maximized && card.classList.contains('ov-card')) card.scrollIntoView({ block: 'nearest', inline: 'nearest' });
  // A project's Cards: the tab's Split shows this session when the user goes back to it.
  if (overviewScope && typeof helpers().rememberProjectSession === 'function') {
    helpers().rememberProjectSession(overviewScope.projectId as string, id);
    if (typeof helpers().saveProjectsUi === 'function') helpers().saveProjectsUi();
  }
  refreshSessionsBar();
  if (focusTerminal) openTerminals().get(id)?.terminal.focus();
}

/** Focus a session's card, turning to its page; a session just started gets its card first. */
export function overviewFocus(id: string | null | undefined): void {
  if (!id || !own.isSessionOverviewOpen()) return;
  const root = ovState.root as HTMLElement;
  // An open session's card is its live one, even while its closed card is still drawn.
  const closedCard = (): HTMLElement | null => (!openTerminals().has(id) ? overviewClosedCardOf(id) : null);
  if (!root.contains(own.overviewHolderOf(id) || closedCard() || null)) {
    own.renderSessionOverview();
    const page = ovState.pageOf.get(id);
    if (page !== undefined && page !== ovState.page) {
      ovState.page = page;
      own.renderSessionOverview();
    }
  }
  if (root.contains(own.overviewHolderOf(id))) {
    own.selectOverviewCard(id);
  } else if (closedCard()) {
    // A closed session's card takes the keys; the session in focus stays the one it was.
    focusOverviewClosedCard(id);
  } else {
    // Not on the page (filtered out): it is still the session in focus.
    setActiveSession(id);
    clearNotifications(id);
  }
}

/** The card fills the page's body; again, or Esc, puts it back. A docked session's pane does the same (dock.ts). */
export function toggleOverviewMaximize(id: string): void {
  if (toggleOverviewDockZoom(id)) return;
  const card = gridCards().get(id);
  const entry = openTerminals().get(id);
  if (!card || !entry || !ovState.root?.contains(card)) return;
  const wasMaximized = ovState.maximized === entry;
  for (const other of ovState.cards.values()) {
    other.classList.remove('ov-maximized');
    other.querySelector('.ov-btn-max')?.classList.remove('active');
  }
  ovState.maximized = wasMaximized ? null : entry;
  card.classList.toggle('ov-maximized', !wasMaximized);
  (card.querySelector('.ov-btn-max') as Element).classList.toggle('active', !wasMaximized);
  // Beside docked sessions, the cards' area fills the body around it.
  paintOverviewDock();
  // The card is the session in focus; the keys stay where they are, so Esc can put it back.
  own.selectOverviewCard(id, { focusTerminal: false });
}

/** The session that fills the page's body: a maximized card's, or a docked pane's. */
export function overviewMaximizedId(): string | null {
  if (ovState.maximized) return ovState.maximized.session.sessionId;
  return overviewDockZoomedId();
}

export function turnOverviewPage(step: number): boolean {
  const page = Math.min(Math.max(0, ovState.page + step), ovState.pages - 1);
  if (page === ovState.page) return false;
  ovState.page = page;
  resetOverviewPan();
  own.renderSessionOverview();
  return true;
}

// ---- Layout ----

/** The cards' size for the space the page has now (CSS variables on .ov-cards). */
export function layoutSessionOverview(): void {
  const el = ovState.cardsEl;
  const drawn = ovState.layout;
  if (!el || !drawn) return;
  const prefs = (overviewPrefs as OverviewPrefs).layout;
  const style = getComputedStyle(el);
  const width = el.clientWidth - parseFloat(style.paddingLeft) - parseFloat(style.paddingRight);
  const height = el.clientHeight - parseFloat(style.paddingTop) - parseFloat(style.paddingBottom);
  if (width <= 0 || height <= 0) return;
  // A group's header, and the gap under it when its cards show.
  const headerHeight = drawn.grouped ? (el.querySelector<HTMLElement>('.ov-group-header')?.offsetHeight || 0) : 0;
  const header = drawn.grouped ? headerHeight + OV_GROUP_GAP : 0;
  const count = drawn.shown.reduce((n, item) => n + item.cards.length, 0);
  let cardWidth = prefs.cardWidth;
  let cardHeight = prefs.cardHeight;
  let cols = prefs.cols;
  let rows = prefs.rows;
  if (drawn.carousels) {
    // Carousels keep the card size; with Fit their cards share the carousel instead (CSS).
  } else if (prefs.mode === 'grid-fit') {
    // The page holds every card it has, headers included: its rows share what
    // the headers leave. The gaps between groups count as gaps between rows; a
    // collapsed group adds one, and no gap under its header.
    const rowsUsed = drawn.grouped
      ? Math.max(1, drawn.shown.reduce((n, item) => n + Math.ceil(item.cards.length / prefs.cols), 0))
      : prefs.rows;
    const space = drawn.shown.reduce(
      (left, item) => left - (item.collapsed ? headerHeight + OV_GAP : header), height);
    const geometry = layoutGeometry({ ...prefs, rows: rowsUsed }, { width, height: space, count, gap: OV_GAP });
    cardHeight = Math.max(OV_MIN_CARD_HEIGHT, geometry.cardHeight);
    cardWidth = geometry.cardWidth;
  } else {
    const across = prefs.mode === 'grid-across' || prefs.mode === 'columns';
    const geometry = layoutGeometry(prefs, { width, height: across ? height - header : height, count, gap: OV_GAP });
    cols = geometry.cols;
    rows = geometry.rows;
    cardWidth = geometry.cardWidth;
    cardHeight = Math.max(OV_MIN_CARD_HEIGHT, geometry.cardHeight);
  }
  el.style.setProperty('--ov-cols', String(Math.max(1, cols)));
  el.style.setProperty('--ov-rows', String(Math.max(1, rows)));
  el.style.setProperty('--ov-card-w', `${Math.max(1, cardWidth)}px`);
  el.style.setProperty('--ov-card-h', `${cardHeight}px`);
}

// ---- Keys ----

/** Cmd/Ctrl+Arrows move between cards, Cmd/Ctrl+Shift+[ ] go through them in order, Esc ends Maximize. */
export function onOverviewKeydown(e: KeyboardEvent): void {
  if (!own.isSessionOverviewOpen()) return;
  const target = e.target as HTMLElement | null;
  const inTerminal = !!target?.closest?.('.terminal-container');
  const maximizedId = own.overviewMaximizedId();
  if (e.key === 'Escape') {
    // A terminal keeps its Esc: the CLIs use it to interrupt.
    if (!maximizedId || inTerminal || isTextEditingTarget(target)) return;
    if (openContextMenu()) return;
    if (target !== document.body && !(ovState.root as HTMLElement).contains(target)) return;
    e.preventDefault();
    e.stopPropagation();
    own.toggleOverviewMaximize(maximizedId);
    return;
  }
  const mod = platformIsMac() ? e.metaKey : e.ctrlKey;
  if (!mod || e.altKey) return;
  // Text fields keep Cmd+Arrows for their cursor; a terminal's own textarea does not.
  if (isTextEditingTarget(target) && !(target as HTMLElement).classList.contains('xterm-helper-textarea')) return;
  const arrows: Record<string, 'left' | 'right' | 'up' | 'down' | undefined> = { ArrowLeft: 'left', ArrowRight: 'right', ArrowUp: 'up', ArrowDown: 'down' };
  const arrow = arrows[e.key];
  if (!e.shiftKey && arrow) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!maximizedId) own.navigateOverview(arrow);
    return;
  }
  if (e.shiftKey && (e.code === 'BracketLeft' || e.code === 'BracketRight')) {
    e.preventDefault();
    e.stopImmediatePropagation();
    if (!maximizedId) own.cycleOverview(e.code === 'BracketLeft' ? -1 : 1);
  }
}

/** grid-view.ts navigateGrid, over the page's cards: the nearest card that way; past the edge, the next page. */
export function navigateOverview(direction: 'left' | 'right' | 'up' | 'down'): void {
  const root = ovState.root as HTMLElement;
  const cards = [...root.querySelectorAll<HTMLElement>('.ov-card')];
  if (cards.length === 0) return;
  const idOfCard = (card: HTMLElement): string => card.dataset.sessionId as string;
  const current = own.overviewCurrentCard();
  if (!current || !cards.includes(current)) { own.overviewFocus(idOfCard(cards[0])); return; }
  const cur = current.getBoundingClientRect();
  const curX = cur.left + cur.width / 2;
  const curY = cur.top + cur.height / 2;
  let best: HTMLElement | null = null;
  let bestDist = Infinity;
  for (const card of cards) {
    if (card === current) continue;
    const r = card.getBoundingClientRect();
    const dx = r.left + r.width / 2 - curX;
    const dy = r.top + r.height / 2 - curY;
    const valid = { left: dx < -10, right: dx > 10, up: dy < -10, down: dy > 10 }[direction];
    if (!valid) continue;
    const dist = direction === 'left' || direction === 'right' ? Math.abs(dy) * 3 + Math.abs(dx) : Math.abs(dx) * 3 + Math.abs(dy);
    if (dist < bestDist) { bestDist = dist; best = card; }
  }
  if (best) { own.overviewFocus(idOfCard(best)); return; }
  const forward = direction === 'right' || direction === 'down';
  if (own.turnOverviewPage(forward ? 1 : -1)) {
    const onPage = [...root.querySelectorAll<HTMLElement>('.ov-card')];
    const next = forward ? onPage[0] : onPage[onPage.length - 1];
    if (next) own.overviewFocus(idOfCard(next));
  }
}

export function cycleOverview(step: number): void {
  const ids = ovState.order;
  if (ids.length === 0) return;
  const index = ids.indexOf(own.overviewCurrentCard()?.dataset.sessionId || (app.activeSessionId as string));
  own.overviewFocus(index === -1 ? ids[0] : ids[(index + step + ids.length) % ids.length]);
}

// ---- Start, and sessions shown from elsewhere ----

/** The end of the app's start (app/shell/init.ts): the terminals are back, so the Sessions tab may open the page. */
export function onAppRestored(): void {
  if (own.sessionOverviewUnavailable()) return;
  sessionOverviewReady = true;
  if (app.activeTab !== 'sessions' || activeTaskView()) return;
  // The active session may still be resuming: when it shows, it shows here.
  if (app.activeSessionId && !openTerminals().has(app.activeSessionId)) own.overviewAdopt(app.activeSessionId);
  own.openSessionOverview();
}

/** What the classic script did on DOMContentLoaded: read the saved choices, then wrap showSession. */
export function onOverviewPageReady(): void {
  own.ensureOverviewPrefs();
  if (own.sessionOverviewUnavailable()) return;
  // showSession's owner (terminal/terminal-manager.ts) runs this around the showSession of the moment, as the
  // classic script's replacement of the old page global did.
  wrapShowSession(current => {
    const original = current as ShowSession;
    ovState.originalShowSession = original;
    return function showSessionOverOverview(sessionId: string, ...rest: unknown[]) {
      // Leaving for a session (openSessionNormally): the Projects tab shows no other one.
      const exit = ovState.exit;
      if (exit) {
        if (sessionId !== exit.id) return undefined;
        exit.shown = true;
        return original(sessionId, ...rest);
      }
      if (!own.isSessionOverviewOpen()) {
        // Another page covers it on the Sessions tab (the Task Manager, Settings): the same way out.
        return sessionId && own.overviewOwnsSessionsTab() ? own.openSessionNormally(sessionId) : original(sessionId, ...rest);
      }
      // A session resumed from the page, or just started while it is open, stays
      // on it. (Plain terminals stay pending for good: only one made just now counts.)
      const entry = sessionId ? openTerminals().get(sessionId) : null;
      const justStarted = pendingStarts().has(sessionId as string) && !!entry && ovState.bornHere.has(entry);
      if (sessionId && (ovState.adopted.has(sessionId) || justStarted)) {
        ovState.adopted.delete(sessionId);
        return own.overviewFocus(sessionId);
      }
      // A project's Cards: a session with a card or a pane here is focused there.
      if (overviewScope && sessionId && ovState.root?.contains(own.overviewHolderOf(sessionId) || null)) {
        return own.overviewFocus(sessionId);
      }
      return own.openSessionNormally(sessionId);
    } as ShowSessionFn;
  });
}

// ---- The page globals of the tests' worlds (testing/page-names) ----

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

type OverviewPage = typeof functions;

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own: OverviewPage = { ...functions };

/** The constants and the state object the classic script declared. */
const constants = {
  OV_GAP, OV_GROUP_GAP, OV_REFRESH_MS, OV_MIN_CARD_HEIGHT, OV_ICONS, OV_WORKTREE_PATH, ovState, ovScopes,
};

/** The `let`s other scripts read and assign, as accessors bound to this module's variables. */
const variables: Record<string, { get(): unknown; set(value: unknown): void }> = {
  overviewPrefs: { get: () => overviewPrefs, set: value => { overviewPrefs = value as OverviewPrefs | null; } },
  overviewScope: { get: () => overviewScope, set: value => { overviewScope = value as OverviewScope | null; } },
  sessionOverviewReady: { get: () => sessionOverviewReady, set: value => { sessionOverviewReady = value as boolean; } },
  overviewLifecycle: { get: () => overviewLifecycle, set: value => { overviewLifecycle = value as OverviewLifecycle | null; } },
};

/** What the tests' page names publish (testing/page-names/views/overview/overview.ts): the functions, the table the calls between them go through, the constants and the variables. */
export const overviewPage = { functions, calls: own, constants, variables };

/** What session-overview.js did when it loaded: its DOMContentLoaded listener. */
export function installSessionOverview(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', onOverviewPageReady, { once: true });
}
