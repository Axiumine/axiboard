// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// --- Session Overview controls: the Sessions tab ---
// The Sessions tab lists no sessions any more. Selecting it opens the Session
// Overview (session-overview.js), a click on it again brings the page back over
// whatever covers it (app/shell/tabs.ts), and its sidebar holds the page's controls in
// #overview-panel, top to bottom: the buttons, the search, which sessions, the
// filters, the sort, the groups and the layout. Every choice goes through
// setOverviewPrefs, which normalizes it, saves it in overview.prefs.v1 and
// draws the page. The Projects tab keeps its list.
//
// The search finds sessions by title and folder name from the first character,
// and with "Search in messages" by what their messages say, from 3 characters
// (window.api.searchSessions). The page shows what it found (overviewSearch),
// minus what was left out of this search (overviewLeftOut, which the cards'
// menus fill through overviewLeaveOutItems). The results are a snapshot of
// ids, so a session started from the page during the search joins them
// (keepInOverviewSearch, from session-overview.js noteNewTerminals), and a
// result, or a session left out, keeps that under its new id when its session
// changes id (session-detected, session-forked).
//
// The rest of the page reaches it through imports: the tab handler (app/shell/tabs.ts)
// calls showOverviewTab for the Sessions tab and hides #overview-panel for the
// others, refreshSidebar (app/shell/sidebar-controls.ts) ends with
// refreshOverviewTab, and showAddProjectDialog (views/dialogs) takes { onAdded }.
// Never in a project window or a session window.
//
// The same panel shows in a project's Sessions tab, in the bar's "Filter &
// view" popover (sessions-tab.js): showOverviewPanelIn(el) draws it there for
// the project's Cards, without the buttons on top and without Place, and every
// choice goes to the project's prefs (setOverviewPrefs follows the page's
// scope). hideOverviewPanelIn(el) gives the panel back to the sidebar.
//
// Formerly the classic script session-overview-panel.js: installOverviewPanel
// registers what it did when the page was loaded (at DOMContentLoaded, as it did). The markup
// is OverviewPanel.tsx, rendered into the sidebar's element or the popover
// (the lists its selects and CLI boxes offer are its props); the controller
// below sets what each control shows and listens to them, as it did on the
// elements its template made. What it used as page globals it imports (R23d,
// R23g): isProjectSnoozed, confirmStopWork and stopRunningWork from the project
// flows (projectFlows(), made at install, read when a function runs). Calls
// between this module's own functions go through `own`, at call time, so a
// function a test replaced is the one that runs.
//
// The search is in panel-search.ts, what the controls offer in panel-choices.ts, what they do in
// panel-controls.ts and what they show in panel-sync.ts. They read the rest of the page through `outer`
// (panel-state.ts), filled here: this module alone imports areas that import it.
import type { Harness } from '../../../../shared/src/remote/dto-files';
import { unmountIsland } from '../../app/mount';
import { sessionEventTime } from '../../app/shell/activity';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, el, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { restoreTerminalArea } from '../../app/shell/terminal-area';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { encodeProjectPath } from '../../ui/utils';
import { showAddProjectDialog } from '../dialogs/dialogs';
import { showNewSessionPopover } from '../dialogs/new-session-popover';
import { projectFlows } from '../project-flows/island';
import { newSessionItems } from '../projects/menus-items';
import { projectListGroups, projectSortTime } from '../projects/list-rows';
import { byIdInPage, queryInPage } from '../sidebar/owner-document';
import { sessionTitleMatches } from '../sidebar/search-results';
import { ensureOverviewPrefs, isSessionOverviewReady, openSessionOverview, overviewAppliedPrefs, overviewFolderLabel, overviewFolderOf, overviewLastResults, overviewProjectOf, overviewProjectScope, overviewSessions, ovState, refreshSessionOverview, sessionOverviewUnavailable, setOverviewPrefs } from './overview';
import { overviewCliChoices, overviewPlaceChoices, overviewPlaceFromValue, overviewPlaceValue, paintOverviewPanel } from './panel-choices';
import { bindOverviewPanel, onOverviewNumber, onOverviewSlider } from './panel-controls';
import { changeOverviewSearch, followOverviewSearchRekey, keepInOverviewSearch, leaveOutOfOverviewSearch, overviewLeaveOutItems, overviewSearchIds, overviewSearchSummary, rerunOverviewSearch, runOverviewSearch, stopOverviewResults, syncOverviewResults } from './panel-search';
import { OVP_MENU_FOLDERS, OVP_MENU_PROJECTS, OVP_MESSAGE_SEARCH_MIN, OVP_SEARCH_DEBOUNCE_MS, own, ovPanel, bindPanelCalls, bindPanelOuter, overviewLeftOut as leftOut, overviewSearchKept as searchKept, search } from './panel-state';
import type { CachedFolder, OverviewSearch } from './panel-state';
import { syncOverviewClis, syncOverviewControls, syncOverviewPlaces } from './panel-sync';
import { overviewDefaults, overviewFiltersActive } from './session-overview-model';
import type { WindowApi } from '../../../common/ipc/types';
import type { MenuEntry, MenuItem } from '../../ui/menu-model';
import type { PProject } from '../projects/types';
import type { OverviewSession } from './overview';
import type { TaskProject } from '../task-runner/model';

// Declared or re-exported one by one: the classic tests' module shims (testing/module-shims.js) miss an export list.
export const overviewLeftOut = leftOut;
export const overviewSearchKept = searchKept;
export { keepInOverviewSearch, overviewLeaveOutItems, typeOverviewSearch } from './panel-search';

// ---- What the panel reads from other areas ----

/** The project and folder lists of the page's state, typed for the panel. */
const projectTreeAll = (): { projects?: PProject[] } | undefined => app.cachedProjectTreeAll;
const projectTree = (): { projects?: PProject[] } | undefined => app.cachedProjectTree;
const cachedAllFolders = (): CachedFolder[] | undefined => app.cachedAllProjects;
const cachedFolders = (): CachedFolder[] | undefined => app.cachedProjects;
/** newSessionItems with the one argument the classic script gave it (a project's own menu, no track). */
const newSessionMenu = (project: PProject): MenuEntry[] => newSessionItems(project, null);

/** The project flows as the panel calls them: methods of the flows (they keep their `this`), read when called. */
const flows = () => projectFlows();

/** The parts of window.api the panel calls (all optional: the page may not have them yet). */
type PanelApi = Partial<Pick<WindowApi, 'getHarnesses' | 'searchSessions' | 'onSessionDetected' | 'onSessionForked'>>;
const panelApi = (): PanelApi | null | undefined => (typeof window !== 'undefined' ? window.api : null);

/** What the panel's parts read of the page, each when used: a test's world replaces what this module imports. */
const panelOuter = {
  get ensureOverviewPrefs() {
    return ensureOverviewPrefs;
  },
  get openSessions(): Map<string, { session?: OverviewSession } | undefined> {
    return openSessions;
  },
  get ovState() {
    return ovState;
  },
  get overviewAppliedPrefs() {
    return overviewAppliedPrefs;
  },
  get overviewDefaults() {
    return overviewDefaults;
  },
  get overviewFiltersActive() {
    return overviewFiltersActive;
  },
  get overviewFolderLabel() {
    return overviewFolderLabel;
  },
  get overviewFolderOf() {
    return overviewFolderOf;
  },
  get overviewLastResults() {
    return overviewLastResults;
  },
  get overviewProjectOf() {
    return overviewProjectOf;
  },
  get overviewProjectScope() {
    return overviewProjectScope;
  },
  get overviewSessions() {
    return overviewSessions;
  },
  get panelApi() {
    return panelApi;
  },
  get PICONS() {
    return PICONS;
  },
  get projectFlows() {
    return flows;
  },
  get projectTreeAll() {
    return projectTreeAll;
  },
  get refreshSessionOverview() {
    return refreshSessionOverview;
  },
  get refreshSidebar() {
    return refreshSidebar;
  },
  get sessionBusyState() {
    return sessionBusyState;
  },
  get sessionMap() {
    return sessionMap;
  },
  get sessionTitleMatches() {
    return sessionTitleMatches;
  },
  get setOverviewPrefs() {
    return setOverviewPrefs;
  },
};
export type PanelOuter = typeof panelOuter;
bindPanelOuter(panelOuter);

/** The search on the page now (the variable is reassigned, so others read it through this). */
export const getOverviewSearch = (): OverviewSearch | null => search.current;
/** Set the search the page is in (overview.ts swaps it with the scope's saved one). */
export const setOverviewSearch = (value: OverviewSearch | null): void => {
  search.current = value;
};

/**
 * What the Overview page asks of the panel, read when it is used (a page without the panel has none of it: the
 * dock's goldens): the search's left-out and kept sets, a session joining the results, the results bar and the
 * panel's redraw, the + New session menu, and the panel's place in a project's popover.
 */
export function overviewPanel(): {
  overviewLeftOut: Set<string>;
  overviewSearchKept: Set<string>;
  keepInOverviewSearch: typeof keepInOverviewSearch;
  refreshOverviewResults: typeof refreshOverviewResults;
  refreshOverviewPanel: typeof refreshOverviewPanel;
  showOverviewNewSession: typeof showOverviewNewSession;
  showOverviewPanelIn: typeof showOverviewPanelIn;
  hideOverviewPanelIn: typeof hideOverviewPanelIn;
} {
  return {
    overviewLeftOut,
    overviewSearchKept,
    keepInOverviewSearch,
    refreshOverviewResults,
    refreshOverviewPanel,
    showOverviewNewSession,
    showOverviewPanelIn,
    hideOverviewPanelIn,
  };
}

// ---- The tab ----

/** The Sessions tab: the controls in the sidebar, and the page, once the app is restored after a start. */
export function showOverviewTab(): void {
  if (sessionOverviewUnavailable()) return;
  own.showOverviewSidebar();
  // During a start the tab shows what it always did: onAppRestored opens the
  // page once the terminals are back.
  if (isSessionOverviewReady()) openSessionOverview();
  else restoreTerminalArea();
}

/** The panel in place of the list, its combos and the search field the other tabs share. */
function showOverviewSidebar(): void {
  const panel = byIdInPage('overview-panel');
  if (!panel) return;
  el('sessionFilters').style.display = 'none';
  el('searchBar').style.display = 'none';
  el('sidebarContent').style.display = 'none';
  panel.hidden = false;
  own.renderOverviewPanel();
  own.loadOverviewClis();
}

/** Where the panel is in sight: a project's "Filter & view" popover, or the Sessions tab's sidebar; null when nowhere. */
function overviewPanelHost(): HTMLElement | null {
  if (ovPanel.popover?.isConnected) return ovPanel.popover;
  const el = byIdInPage('overview-panel');
  return el && !el.hidden ? el : null;
}

function overviewPanelShown(): boolean {
  return !!own.overviewPanelHost();
}

/** The panel in a project's "Filter & view" popover (sessions-tab.js). */
export function showOverviewPanelIn(el: HTMLElement | null): void {
  if (!el) return;
  ovPanel.popover = el;
  own.renderOverviewPanel();
  own.loadOverviewClis();
}

export function hideOverviewPanelIn(el: HTMLElement | null): void {
  if (ovPanel.popover !== el) return;
  ovPanel.popover = null;
  // Drawn again in the sidebar the next time it is in sight.
  if (ovPanel.el === el) ovPanel.el = null;
}

/**
 * refreshSidebar's last step: the sessions or their state moved, so the page and
 * the panel are drawn again. `options` are refreshSessionOverview's.
 */
export function refreshOverviewTab(options?: { resort?: boolean }): void {
  refreshSessionOverview(options);
  own.refreshOverviewPanel();
}

/** The panel drawn again when it is in sight (setOverviewPrefs calls it too: a choice made on the page). */
export function refreshOverviewPanel(): void {
  if (own.overviewPanelShown()) own.renderOverviewPanel();
}

/** The results bar alone, after any render of the page (its timer's, an observer's, a page turn), when it is in sight. */
export function refreshOverviewResults(): void {
  if (ovPanel.el && own.overviewPanelShown()) own.syncOverviewResults();
}

function loadOverviewClis(): void {
  const api = panelApi();
  if (typeof api?.getHarnesses !== 'function') return;
  api
    .getHarnesses()
    .then((list: Harness[] | null | undefined) => {
      ovPanel.clis = (list || []).filter((h) => h.enabled).map((h) => h.id);
      own.refreshOverviewPanel();
    })
    .catch(() => {});
}

// ---- The panel ----

/** Draw the panel: built the first time, then each control set from the prefs, the CLIs and places known, and the results bar. */
function renderOverviewPanel(): void {
  const el = own.overviewPanelHost() || byIdInPage('overview-panel');
  if (!el) return;
  if (ovPanel.el !== el) own.buildOverviewPanel(el);
  own.syncOverviewPanel();
}

function buildOverviewPanel(el: HTMLElement): void {
  ovPanel.el = el;
  // The markup is drawn anew in this element, with its lists.
  unmountIsland(el, { sync: true });
  el.replaceChildren();
  paintOverviewPanel(el, true);
  bindOverviewPanel(el);
}

/** Each control as the prefs say, the ones that do nothing now hidden or switched off. */
function syncOverviewPanel(): void {
  const el = ovPanel.el;
  if (!el) return;
  // The lists the controls offer (the CLIs known, the places, a project's sorts and groupings) before their values.
  paintOverviewPanel(el);
  syncOverviewControls(el);
}

// ---- + New session ----

/** A folder's entry in the Sessions lists, or one made up for a folder just added. */
export function overviewFolderFor(projectPath: string): CachedFolder {
  return (cachedAllFolders() || []).find((folder) => folder.projectPath === projectPath) || { projectPath, folder: encodeProjectPath(projectPath), sessions: [] };
}

/**
 * A folder's New session popover (dialogs.js), kept inside the window. It hangs
 * from its anchor's left edge, and the overview's buttons that open it (the
 * page header's "+ New session", a group's + and ⋯) are at the page's right
 * edge. It is laid out again once main has listed the CLIs, so it is watched.
 */
export function showOverviewNewSessionPopover(folder: TaskProject, anchor: HTMLElement): void {
  showNewSessionPopover(folder, anchor);
  const popover = typeof document !== 'undefined' ? queryInPage('.new-session-popover') : null;
  if (!popover) return;
  const keepInside = (): void => {
    const max = window.innerWidth - popover.offsetWidth - 8;
    if (parseFloat(popover.style.left) > max) popover.style.left = `${Math.max(8, max)}px`;
  };
  keepInside();
  new MutationObserver(keepInside).observe(popover, { childList: true, attributes: true, attributeFilter: ['style'] });
}

/** The projects of the menu: not done, starred first, then the busiest. */
function overviewMenuProjects(): PProject[] {
  const projects = projectTree()?.projects || [];
  const groups = projectListGroups(projects, { isSnoozed: (project) => flows().isProjectSnoozed(project), sortTime: projectSortTime });
  return [...groups.starred, ...groups.active, ...groups.snoozed].slice(0, OVP_MENU_PROJECTS);
}

/** The folders of the menu: the ones with the latest activity. */
function overviewMenuFolders(): CachedFolder[] {
  const latest = (folder: CachedFolder): number => Math.max(0, ...(folder.sessions || []).map((session) => sessionEventTime(session) || 0));
  return (cachedFolders() || [])
    .filter((folder) => folder.projectPath)
    .map((folder) => ({ folder, time: latest(folder) }))
    .sort((a, b) => b.time - a.time)
    .slice(0, OVP_MENU_FOLDERS)
    .map(({ folder }) => folder);
}

/**
 * "+ New session" (the panel and the page's header): a project's CLIs, a
 * recent folder's, or a folder chosen now. A session started while the page is
 * open shows on it, in focus.
 */
export function showOverviewNewSession(anchor: HTMLElement): void {
  const items: MenuItem[] = [];
  const projects = own.overviewMenuProjects();
  if (projects.length) {
    items.push({ head: 'Projects' });
    for (const project of projects) items.push({ label: project.name, icon: PICONS.dashboard(13), submenu: newSessionMenu(project) });
  }
  const folders = own.overviewMenuFolders();
  if (folders.length) {
    if (items.length) items.push({ sep: true });
    items.push({ head: 'Recent folders' });
    for (const folder of folders) {
      items.push({
        label: overviewFolderLabel(folder.projectPath),
        icon: PICONS.folder(13),
        onClick: () => own.showOverviewNewSessionPopover(folder, anchor),
      });
    }
  }
  if (items.length) items.push({ sep: true });
  items.push({
    label: 'Choose folder…',
    icon: PICONS.plus(13),
    // A folder with no session would not show on the page: go on to start one.
    onClick: () => showAddProjectDialog({ onAdded: (projectPath: string) => own.showOverviewNewSessionPopover(own.overviewFolderFor(projectPath), anchor) }),
  });
  showContextMenu(items, { anchor });
}

// Every function the page calls by its name, and the ones this module calls through `own`.
const functions = {
  showOverviewTab,
  showOverviewSidebar,
  overviewPanelHost,
  overviewPanelShown,
  showOverviewPanelIn,
  hideOverviewPanelIn,
  refreshOverviewTab,
  refreshOverviewPanel,
  refreshOverviewResults,
  loadOverviewClis,
  overviewSearchIds,
  runOverviewSearch,
  setOverviewSearch: changeOverviewSearch,
  keepInOverviewSearch,
  followOverviewSearchRekey,
  rerunOverviewSearch,
  overviewSearchSummary,
  overviewLeaveOutItems,
  leaveOutOfOverviewSearch,
  stopOverviewResults,
  overviewCliChoices,
  overviewPlaceChoices,
  overviewPlaceValue,
  overviewPlaceFromValue,
  renderOverviewPanel,
  buildOverviewPanel,
  onOverviewNumber,
  onOverviewSlider,
  syncOverviewPanel,
  syncOverviewClis,
  syncOverviewPlaces,
  syncOverviewResults,
  overviewFolderFor,
  showOverviewNewSessionPopover,
  overviewMenuProjects,
  overviewMenuFolders,
  showOverviewNewSession,
};

export type PanelCalls = typeof functions;
bindPanelCalls({ ...functions });

/**
 * Whether this is a project window or a session window (session-overview.js:
 * sessionOverviewUnavailable). It is not defined when this is installed, and
 * the page does nothing there: the DOMContentLoaded handler asks it.
 */
function onPageReady(): void {
  if (sessionOverviewUnavailable()) return;
  // The page mounts and unmounts as a child of #main: the results bar counts
  // its first render, or nothing once it is gone.
  const main = document.getElementById('main');
  if (main) new MutationObserver(() => own.refreshOverviewPanel()).observe(main, { childList: true });
  // A result keeps its card when its session changes id, as the shell (ipc.ts) moves its terminal.
  const api = panelApi();
  api?.onSessionDetected?.((oldId, newId) => own.followOverviewSearchRekey(oldId, newId));
  api?.onSessionForked?.((oldId, newId) => own.followOverviewSearchRekey(oldId, newId));
  // A start opens on the Sessions tab until the shell clicks the remembered one.
  if (app.activeTab === 'sessions') own.showOverviewSidebar();
}

/** Every name session-overview-panel.js declared as a page global (the tests' worlds: testing/page-names/views/overview/panel.ts). */
function panelGlobals(): Record<string, unknown> {
  return {
    OVP_SEARCH_DEBOUNCE_MS,
    OVP_MESSAGE_SEARCH_MIN,
    OVP_MENU_PROJECTS,
    OVP_MENU_FOLDERS,
    overviewLeftOut,
    overviewSearchKept,
    ovPanel,
    ...functions,
  };
}

/**
 * What the tests' page names publish: the names, the functions, the table the calls between them go through, and
 * overviewSearch, the page variable (the module's variable itself, for whoever reads or sets it: session-overview.js
 * assigned it when the scope changes, sessions-tab.js read it).
 */
export const overviewPanelPage = {
  globals: panelGlobals,
  functions,
  calls: own,
  overviewSearch: {
    get: getOverviewSearch,
    set: setOverviewSearch,
  },
};

/** What session-overview-panel.js did when it loaded: its DOMContentLoaded listener. */
export function installOverviewPanel(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', onPageReady, { once: true });
}
