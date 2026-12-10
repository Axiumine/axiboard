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
import { createElement } from 'react';
import * as SessionViewModel from '../../../../shared/src/session-view-model';
import { mountIsland, unmountIsland } from '../../app/mount';
import { sessionEventTime } from '../../app/shell/activity';
import { refreshSidebar } from '../../app/shell/sidebar-controls';
import { app, el, openSessions, sessionBusyState, sessionMap } from '../../app/shell/state';
import { restoreTerminalArea } from '../../app/shell/tabs';
import { showContextMenu } from '../../ui/context-menu';
import { PICONS } from '../../ui/icons';
import { encodeProjectPath } from '../../ui/utils';
import { showAddProjectDialog } from '../dialogs/dialogs';
import { showNewSessionPopover } from '../dialogs/new-session-popover';
import { projectFlows } from '../project-flows/island';
import { newSessionItems } from '../projects/menus-items';
import { projectListGroups, projectSortTime } from '../projects/list-rows';
import { activeElementInPage, byIdInPage, queryInPage } from '../sidebar/owner-document';
import { sessionTitleMatches } from '../sidebar/search-results';
import { OverviewPanel } from './OverviewPanel';
import {
  ensureOverviewPrefs, isSessionOverviewReady, openSessionOverview, overviewAppliedPrefs, overviewFolderLabel, overviewFolderOf,
  overviewLastResults, overviewProjectOf, overviewProjectScope, overviewSessions, ovState, refreshSessionOverview,
  sessionOverviewUnavailable, setOverviewPrefs,
} from './overview';
import { OVERVIEW_LAYOUTS, OVERVIEW_LIMITS, overviewDefaults, overviewFiltersActive } from './session-overview-model';
import type { Choice, OverviewPanelProps } from './OverviewPanel';

// ---- Types and what the panel reads from other areas ----

interface OverviewSession { sessionId: string; projectPath?: string; [key: string]: unknown }
/** A place the sessions are filtered to. */
type OverviewPlace = { kind: 'folder'; path: string } | { kind: 'project'; id: string } | null;
interface OverviewPrefs {
  search: { inMessages: boolean; which: string; n: number };
  includeClosed?: boolean;
  showArchived: boolean;
  filters: { status: string; pinned: string; clis: string[]; period: string; place: OverviewPlace };
  sort: { by: string; dir: string };
  group: { by: string; display: string; axis: string; fit: boolean };
  layout: { mode: string; cols: number; rows: number; cardWidth: number; cardHeight: number };
  [key: string]: unknown;
}
/** What the page's last render counted (session-overview.js). */
interface OverviewResults { total: number; runningIds: string[] }
interface FolderInfo { key: string; label: string }
interface RunningWork { sessions: unknown[]; tasks: unknown[]; busy: unknown[] }
interface ProjectInfo { id: string; name: string; [key: string]: unknown }
interface CachedFolder { projectPath?: string; folder?: string; sessions?: OverviewSession[]; [key: string]: unknown }
interface MenuItem {
  label?: string;
  icon?: string;
  head?: string;
  sep?: boolean;
  submenu?: unknown;
  onClick?: () => unknown;
}

/** openSessions and sessionBusyState as the panel reads them. */
const panelOpen = (): Map<string, { session?: OverviewSession } | undefined> => openSessions as unknown as Map<string, { session?: OverviewSession } | undefined>;
const busyState = (): Map<string, boolean> => sessionBusyState as unknown as Map<string, boolean>;
/** The project and folder lists of the page's state, typed for the panel. */
const projectTreeAll = (): { projects?: ProjectInfo[] } | undefined => app.cachedProjectTreeAll as { projects?: ProjectInfo[] } | undefined;
const projectTree = (): { projects?: ProjectInfo[] } | undefined => app.cachedProjectTree as { projects?: ProjectInfo[] } | undefined;
const cachedAllFolders = (): CachedFolder[] | undefined => app.cachedAllProjects as CachedFolder[] | undefined;
const cachedFolders = (): CachedFolder[] | undefined => app.cachedProjects as CachedFolder[] | undefined;
/** newSessionItems with the one argument the classic script gave it (a project's own menu, no track). */
const newSessionMenu = (project: ProjectInfo): unknown => (newSessionItems as unknown as (project: ProjectInfo) => unknown)(project);

/** The project flows as the panel calls them: methods of the flows (they keep their `this`), read when called. */
const flows = (): { confirmStopWork(project: null, running: RunningWork, options: { where: string }): Promise<boolean>; stopRunningWork(running: RunningWork): Promise<unknown>; isProjectSnoozed: unknown } => projectFlows() as never;

/** The parts of window.api the panel calls (all optional: the page may not have them yet). */
interface PanelApi {
  getHarnesses?: () => Promise<Array<{ id: string; enabled?: boolean }> | null | undefined>;
  searchSessions?: (query: string, options: { which: string; n: number }) => Promise<string[] | null | undefined>;
  onSessionDetected?: (listener: (oldId: string, newId: string) => void) => unknown;
  onSessionForked?: (listener: (oldId: string, newId: string) => void) => unknown;
}
const panelApi = (): PanelApi | null | undefined => (typeof window !== 'undefined' ? (window.api as unknown as PanelApi | undefined) : null);

const OVP_SEARCH_DEBOUNCE_MS = 200;
// As the message index (a trigram): shorter queries find nothing in messages.
const OVP_MESSAGE_SEARCH_MIN = 3;
// The "+ New session" menu: the projects and the recent folders it lists.
const OVP_MENU_PROJECTS = 12;
const OVP_MENU_FOLDERS = 6;

/** The search on the page: the query and the ids it found. */
interface OverviewSearch { query: string; ids: Set<string> }

// The search on the page: { query, ids: Set of session ids }, or null. The page
// variable overviewSearch (the tests' page names make it an accessor
// bound to this one: session-overview.js assigned it when the scope changes).
let overviewSearch: OverviewSearch | null = null;
/** The search on the page now (the variable is reassigned, so others read it through this). */
export const getOverviewSearch = (): OverviewSearch | null => overviewSearch;
/** Set the search the page is in (overview.ts swaps it with the scope's saved one). */
export const setOverviewSearch = (value: OverviewSearch | null): void => { overviewSearch = value; };
// Sessions left out of this search; a new query starts with none.
export const overviewLeftOut = new Set<string>();
// Sessions started from the page during this search: results whatever they are called. A new query starts with none.
export const overviewSearchKept = new Set<string>();

interface PanelState {
  /** #overview-panel once built (or the project popover it is drawn in). */
  el: HTMLElement | null;
  /** The search field's debounce. */
  timer: ReturnType<typeof setTimeout> | 0;
  /** The latest search: one finishing after it is dropped. */
  seq: number;
  /** The switched-on CLIs' ids, once main has said (getHarnesses). */
  clis: string[] | null;
  /** The lists the controls offer as drawn, to draw them again only when they change. */
  listsKey: string;
  /** Slider moves, drawn once a frame. */
  frame: number;
  sliders: Record<string, number>;
  /** The bar's popover the panel is drawn in (showOverviewPanelIn), or null. */
  popover: HTMLElement | null;
}
const ovPanel: PanelState = {
  el: null,
  timer: 0,
  seq: 0,
  clis: null,
  listsKey: '',
  frame: 0,
  sliders: {},
  popover: null,
};


/**
 * What the Overview page asks of the panel, read when it is used (a page without the panel has none of it: the
 * dock's goldens): the search's left-out and kept sets, a session joining the results, the results bar and the
 * panel's redraw, the + New session menu, and the panel's place in a project's popover.
 */
export function overviewPanel(): {
  overviewLeftOut: Set<string>; overviewSearchKept: Set<string>; keepInOverviewSearch: typeof keepInOverviewSearch;
  refreshOverviewResults: typeof refreshOverviewResults; refreshOverviewPanel: typeof refreshOverviewPanel;
  showOverviewNewSession: typeof showOverviewNewSession; showOverviewPanelIn: typeof showOverviewPanelIn;
} {
  return {
    overviewLeftOut, overviewSearchKept, keepInOverviewSearch, refreshOverviewResults, refreshOverviewPanel, showOverviewNewSession,
    showOverviewPanelIn,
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
  api.getHarnesses().then(list => {
    ovPanel.clis = (list || []).filter(h => h.enabled).map(h => h.id);
    own.refreshOverviewPanel();
  }).catch(() => {});
}

// ---- Search ----

interface SearchDeps {
  sessions: OverviewSession[];
  folderOf: (session: OverviewSession) => FolderInfo;
  search: { inMessages: boolean; which: string; n: number };
  searchMessages: ((query: string, options: { which: string; n: number }) => Promise<string[] | null | undefined>) | null;
}

/**
 * The sessions a query finds: by title or folder name always, and with
 * "Search in messages" by what their messages say, from 3 characters.
 * `searchMessages(query, { which, n })` resolves to ids.
 */
async function overviewSearchIds(query: unknown, { sessions, folderOf, search, searchMessages }: SearchDeps): Promise<Set<string>> {
  const q = String(query || '').trim();
  const ids = new Set<string>();
  if (!q) return ids;
  const lower = q.toLowerCase();
  for (const session of sessions) {
    const folder = String(folderOf(session)?.label || '').toLowerCase();
    if (sessionTitleMatches(session, q) || folder.includes(lower)) ids.add(session.sessionId);
  }
  if (search.inMessages && q.length >= OVP_MESSAGE_SEARCH_MIN && typeof searchMessages === 'function') {
    let hits: string[] | null | undefined = [];
    try { hits = await searchMessages(q, { which: search.which, n: search.n }); } catch { /* the titles and folders stay */ }
    for (const id of hits || []) ids.add(id);
  }
  return ids;
}

/** Search the page for `query`; an empty one ends the search. A search that ends after a later one is dropped. */
async function runOverviewSearch(query: unknown): Promise<void> {
  const q = String(query || '').trim();
  const seq = ++ovPanel.seq;
  if (!q) { own.setOverviewSearch(null); return; }
  const api = panelApi();
  const ids = await own.overviewSearchIds(q, {
    sessions: overviewSessions(),
    folderOf: overviewFolderOf,
    search: ensureOverviewPrefs().search,
    searchMessages: typeof api?.searchSessions === 'function' ? (text, options) => api.searchSessions!(text, options) : null,
  });
  if (seq !== ovPanel.seq) return;
  own.setOverviewSearch({ query: q, ids });
}

/** The page's setOverviewSearch (published by that name): swaps the search and redraws; the exported setOverviewSearch above only assigns the variable. */
function changeOverviewSearch(next: OverviewSearch | null): void {
  // A new query starts with nothing left out and nothing kept; the same query keeps what was.
  const changed = (next?.query ?? null) !== (overviewSearch?.query ?? null);
  if (changed) {
    overviewLeftOut.clear();
    overviewSearchKept.clear();
  } else if (next) {
    for (const id of overviewSearchKept) next.ids.add(id);
  }
  overviewSearch = next;
  // A new or ended search draws the page anew, in the sort's order, from its first page.
  if (changed) ovState.page = 0;
  own.refreshOverviewTab({ resort: changed });
}

/**
 * A session started from the page while a search is on is one of its results:
 * it would get no card otherwise. It stays one when the same query runs again.
 */
export function keepInOverviewSearch(id: string): void {
  if (!overviewSearch || !id) return;
  overviewSearch.ids.add(id);
  overviewSearchKept.add(id);
}

/**
 * A session changed id (Codex's real id, a fork, a plan accepted): a result
 * is still one, and a session left out is still left out, under the new id.
 * The old id stays: a fork's earlier session is still the one it was.
 */
function followOverviewSearchRekey(oldId: string, newId: string): void {
  if (!oldId || !newId || oldId === newId) return;
  if (overviewSearch?.ids.has(oldId)) overviewSearch.ids.add(newId);
  if (overviewSearchKept.has(oldId)) overviewSearchKept.add(newId);
  if (overviewLeftOut.has(oldId)) overviewLeftOut.add(newId);
}

/** The search again, now: "Search in messages", First / Last / All or N changed. A box just emptied ends it. */
function rerunOverviewSearch(): Promise<void> | undefined {
  clearTimeout(ovPanel.timer);
  const input = ovPanel.el?.querySelector<HTMLInputElement>('.ovp-search-input');
  if (input) return own.runOverviewSearch(input.value);
  return undefined;
}

/**
 * "N results" and "Stop N running", from what the page's last render counted
 * (overviewLastResults): its total, as the page's header says, and its running
 * cards once each. Null without a render (the page closed).
 */
function overviewSearchSummary(results: OverviewResults | null): { count: number; running: number } | null {
  if (!results) return null;
  return { count: results.total, running: new Set(results.runningIds).size };
}

/**
 * "Leave out of this search", for a card's menu (session-overview.js and
 * session-overview-closed.js): while a search is on, one item that takes the
 * card's sessions off the page until "Restore N left out" or a new query.
 * Nothing without a search.
 */
export function overviewLeaveOutItems(ids: Array<string | null | undefined> | undefined): MenuItem[] {
  const list = (ids || []).filter((id): id is string => !!id);
  if (!overviewSearch || list.length === 0) return [];
  return [
    { sep: true },
    { label: 'Leave out of this search', icon: PICONS.x(14), onClick: () => own.leaveOutOfOverviewSearch(list) },
  ];
}

/** The sessions go off the page for this search; the page and the panel (Restore N left out) are drawn again. */
function leaveOutOfOverviewSearch(ids: string[]): void {
  for (const id of ids) overviewLeftOut.add(id);
  own.refreshOverviewTab();
}

/** Stop every running session the search shows on the page, after one confirmation. */
async function stopOverviewResults(): Promise<void> {
  const results = overviewLastResults();
  if (!overviewSearch || !results) return;
  const sessions = [...new Set(results.runningIds)]
    .map(id => sessionMap().get(id) || panelOpen().get(id)?.session).filter((s): s is OverviewSession => !!s);
  if (!sessions.length) return;
  const busy = sessions.filter(s => busyState().get(s.sessionId) === true);
  const running: RunningWork = { sessions, tasks: [], busy };
  if (!await flows().confirmStopWork(null, running, { where: `matching "${overviewSearch.query}"` })) return;
  await flows().stopRunningWork(running);
  refreshSidebar();
}

// ---- Choices the controls offer ----

/** The CLIs the filter offers: the switched-on ones (all of them until main says), Terminal, and any already chosen. */
function overviewCliChoices(enabled: string[] | null | undefined, chosen: string[]): string[] {
  return SessionViewModel.CLIS.filter(cli => cli === 'terminal' || !enabled || enabled.includes(cli) || chosen.includes(cli));
}

/**
 * The Place options: the projects and folders that hold sessions, by name, and
 * the place chosen even when it holds none now. A project's sessions
 * (overviewSessions) offer its folders; the caller leaves out its projects.
 */
function overviewPlaceChoices(place: OverviewPlace | undefined): { projects: Choice[]; folders: Choice[] } {
  const projects = new Map<string, string>();
  const folders = new Map<string, string>();
  for (const session of overviewSessions()) {
    const folder = overviewFolderOf(session);
    if (folder.key && !folders.has(folder.key)) folders.set(folder.key, folder.label);
    const project = overviewProjectOf(session);
    if (project && !projects.has(project.id)) projects.set(project.id, project.name);
  }
  if (place?.kind === 'folder' && !folders.has(place.path)) folders.set(place.path, overviewFolderLabel(place.path));
  if (place?.kind === 'project' && !projects.has(place.id)) {
    projects.set(place.id, (projectTreeAll()?.projects || []).find(p => p.id === place.id)?.name || 'Project');
  }
  const byLabel = (a: [string, string], b: [string, string]): number => a[1].localeCompare(b[1]);
  return {
    projects: [...projects].sort(byLabel).map(([id, label]) => [`project:${id}`, label] as const),
    folders: [...folders].sort(byLabel).map(([path, label]) => [`folder:${path}`, label] as const),
  };
}

function overviewPlaceValue(place: OverviewPlace | undefined): string {
  if (place?.kind === 'folder') return `folder:${place.path}`;
  if (place?.kind === 'project') return `project:${place.id}`;
  return 'all';
}

function overviewPlaceFromValue(value: string): OverviewPlace {
  if (value.startsWith('folder:')) return { kind: 'folder', path: value.slice(7) };
  if (value.startsWith('project:')) return { kind: 'project', id: value.slice(8) };
  return null;
}

// ---- The panel ----

/** Whether the panel is a project's (its Cards have no project to filter, group or sort by). */
function inProjectScope(): boolean {
  return !!overviewProjectScope();
}

/** The lists the panel's selects and CLI boxes offer now (the markup's props). */
function overviewPanelProps(): OverviewPanelProps {
  const inProject = inProjectScope();
  const applied = overviewAppliedPrefs();
  const f = applied.filters;
  const choices = own.overviewPlaceChoices(f.place);
  const limit = (key: keyof typeof OVERVIEW_LIMITS): readonly [string, string] => [String(OVERVIEW_LIMITS[key][0]), String(OVERVIEW_LIMITS[key][1])];
  return {
    statusFilters: SessionViewModel.STATUS_FILTERS,
    pinFilters: SessionViewModel.PIN_FILTERS,
    periods: SessionViewModel.PERIODS,
    layouts: OVERVIEW_LAYOUTS,
    sorts: SessionViewModel.sortChoices(inProject),
    groups: SessionViewModel.groupChoices(inProject),
    clis: own.overviewCliChoices(ovPanel.clis, f.clis).map(cli => [cli, SessionViewModel.CLI_LABELS[cli as SessionViewModel.Cli] || cli] as const),
    place: { all: inProject ? 'All folders' : 'All places', projects: inProject ? [] : choices.projects, folders: choices.folders },
    limits: { n: limit('n'), cols: limit('cols'), rows: limit('rows'), cardWidth: limit('cardWidth'), cardHeight: limit('cardHeight') },
  };
}

/** Draws the markup into the panel's element when what its lists offer changed (or it was not drawn yet). */
function paintOverviewPanel(el: HTMLElement, force = false): void {
  const props = overviewPanelProps();
  const key = JSON.stringify(props);
  if (!force && key === ovPanel.listsKey) return;
  ovPanel.listsKey = key;
  mountIsland(el, createElement(OverviewPanel, props), { sync: true });
}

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
  const q = <T extends Element = HTMLElement>(selector: string): T => el.querySelector<T>(selector)!;
  const prefs = (): OverviewPrefs => ensureOverviewPrefs();
  // setOverviewPrefs draws the page, then the panel (refreshOverviewPanel).
  const change = (patch: Record<string, unknown>): void => setOverviewPrefs(patch);
  const value = (e: Event): string => (e.target as HTMLInputElement | HTMLSelectElement).value;

  // Buttons.
  q('.ovp-new').addEventListener('click', e => own.showOverviewNewSession(e.currentTarget as Element));
  q('.ovp-resort').addEventListener('click', () => refreshSessionOverview({ resort: true }));

  // Search: the field shows the search of the page in sight (a project's has its own).
  const input = q<HTMLInputElement>('.ovp-search-input');
  const clear = q<HTMLButtonElement>('.ovp-search-clear');
  input.value = overviewSearch?.query || '';
  clear.hidden = !input.value;
  const searchNow = (): void => { clearTimeout(ovPanel.timer); void own.runOverviewSearch(input.value); };
  input.addEventListener('input', () => {
    clear.hidden = !input.value;
    clearTimeout(ovPanel.timer);
    ovPanel.timer = setTimeout(() => { void own.runOverviewSearch(input.value); }, OVP_SEARCH_DEBOUNCE_MS);
  });
  input.addEventListener('keydown', e => {
    if (e.key === 'Enter') searchNow();
    if (e.key === 'Escape' && input.value) {
      e.stopPropagation();
      input.value = '';
      clear.hidden = true;
      searchNow();
    }
  });
  clear.addEventListener('click', () => {
    input.value = '';
    clear.hidden = true;
    searchNow();
    input.focus();
  });
  q('.ovp-in-messages').addEventListener('change', e => { change({ search: { inMessages: (e.target as HTMLInputElement).checked } }); void own.rerunOverviewSearch(); });
  q('.ovp-which').addEventListener('change', e => { change({ search: { which: value(e) } }); void own.rerunOverviewSearch(); });
  own.onOverviewNumber(q<HTMLInputElement>('.ovp-n'), () => prefs().search.n, n => { change({ search: { n } }); void own.rerunOverviewSearch(); });
  q('.ovp-restore').addEventListener('click', () => { overviewLeftOut.clear(); own.refreshOverviewTab(); });
  q('.ovp-stop').addEventListener('click', () => { void own.stopOverviewResults(); });

  // Sessions.
  q('.ovp-include-closed').addEventListener('change', e => change({ includeClosed: (e.target as HTMLInputElement).checked }));
  q('.ovp-show-archived').addEventListener('change', e => change({ showArchived: (e.target as HTMLInputElement).checked }));

  // Filter.
  q('.ovp-status').addEventListener('change', e => change({ filters: { status: value(e) } }));
  q('.ovp-pinned').addEventListener('change', e => change({ filters: { pinned: value(e) } }));
  q('.ovp-clis').addEventListener('change', () => {
    const clis = [...el.querySelectorAll<HTMLInputElement>('.ovp-clis input:checked')].map(box => box.value);
    change({ filters: { clis } });
  });
  q('.ovp-period').addEventListener('change', e => change({ filters: { period: value(e) } }));
  q('.ovp-place').addEventListener('change', e => change({ filters: { place: own.overviewPlaceFromValue(value(e)) } }));
  q('.ovp-reset-filters').addEventListener('click', () => change({ filters: overviewDefaults().filters }));

  // Sort: desc is each sort's own order (newest first, A to Z), asc reverses it.
  q('.ovp-sort').addEventListener('change', e => change({ sort: { by: value(e) } }));
  q('.ovp-dir').addEventListener('click', () => change({ sort: { dir: prefs().sort.dir === 'asc' ? 'desc' : 'asc' } }));

  // Group.
  q('.ovp-group').addEventListener('change', e => change({ group: { by: value(e) } }));
  for (const seg of el.querySelectorAll<HTMLElement>('.ovp-seg')) {
    seg.addEventListener('click', e => {
      const chosen = (e.target as Element).closest('button')?.dataset.value;
      if (!chosen) return;
      const key = seg.dataset.pref as string;
      change({ group: { [key]: key === 'fit' ? chosen === 'fit' : chosen } });
    });
  }

  // Layout.
  q('.ovp-layout').addEventListener('change', e => change({ layout: { mode: value(e) } }));
  own.onOverviewNumber(q<HTMLInputElement>('.ovp-cols'), () => prefs().layout.cols, cols => change({ layout: { cols } }));
  own.onOverviewNumber(q<HTMLInputElement>('.ovp-rows'), () => prefs().layout.rows, rows => change({ layout: { rows } }));
  own.onOverviewSlider(q<HTMLInputElement>('.ovp-card-width'), 'cardWidth');
  own.onOverviewSlider(q<HTMLInputElement>('.ovp-card-height'), 'cardHeight');
  q('.ovp-reset-view').addEventListener('click', () => change({ layout: overviewDefaults().layout }));
}

/** A number field: kept in its limits (normalizeOverviewPrefs clamps it), and what was saved shown; anything but a number puts the saved one back. */
function onOverviewNumber(input: HTMLInputElement, saved: () => number, apply: (value: number) => void): void {
  input.addEventListener('change', () => {
    const value = Number(input.value);
    if (input.value.trim() !== '' && Number.isFinite(value)) apply(value);
    input.value = String(saved());
  });
}

/** A card size slider: its number follows the thumb, and the page follows once a frame. */
function onOverviewSlider(input: HTMLInputElement, key: string): void {
  input.addEventListener('input', () => {
    ovPanel.sliders[key] = Number(input.value);
    input.parentElement!.querySelector('output')!.textContent = `${input.value} px`;
    if (ovPanel.frame) return;
    ovPanel.frame = requestAnimationFrame(() => {
      ovPanel.frame = 0;
      const layout = ovPanel.sliders;
      ovPanel.sliders = {};
      setOverviewPrefs({ layout });
    });
  });
}

/** Each control as the prefs say, the ones that do nothing now hidden or switched off. */
function syncOverviewPanel(): void {
  const el = ovPanel.el;
  if (!el) return;
  // The lists the controls offer (the CLIs known, the places, a project's sorts and groupings) before their values.
  paintOverviewPanel(el);
  const prefs = ensureOverviewPrefs();
  const q = <T extends Element = HTMLElement>(selector: string): T => el.querySelector<T>(selector)!;
  const setValue = (input: HTMLInputElement | HTMLSelectElement, value: unknown): void => { if (activeElementInPage() !== input) input.value = String(value); };
  const setPressed = (button: HTMLElement, on: boolean): void => { button.setAttribute('aria-pressed', String(on)); button.classList.toggle('active', on); };

  // Search.
  const { inMessages, which, n } = prefs.search;
  q<HTMLInputElement>('.ovp-in-messages').checked = inMessages;
  q<HTMLSelectElement>('.ovp-which').value = which;
  q('.ovp-which').hidden = !inMessages;
  setValue(q<HTMLInputElement>('.ovp-n'), n);
  q('.ovp-n').hidden = !inMessages || which === 'all';

  // Sessions: archived ones are closed ones, so Show archived waits for closed
  // ones. "Not running" is made of closed ones: they are included then.
  const closed = SessionViewModel.includesClosed(prefs);
  const include = q<HTMLInputElement>('.ovp-include-closed');
  include.checked = closed;
  include.disabled = prefs.filters.status === 'stopped';
  include.title = include.disabled ? 'The "Not running" status lists closed sessions' : '';
  q<HTMLInputElement>('.ovp-show-archived').checked = prefs.showArchived;
  q<HTMLInputElement>('.ovp-show-archived').disabled = !closed;
  q('.ovp-archived-check').classList.toggle('disabled', !closed);

  // In a project's Cards there is no project to filter, group or sort by.
  const inProject = inProjectScope();

  // Filter, as the page applies it.
  const applied = overviewAppliedPrefs();
  const f = applied.filters;
  const setChoice = (select: HTMLSelectElement, value: string, on: boolean): void => { select.value = value; select.classList.toggle('is-on', on); };
  setChoice(q<HTMLSelectElement>('.ovp-status'), f.status, f.status !== 'all');
  setChoice(q<HTMLSelectElement>('.ovp-pinned'), f.pinned, f.pinned !== 'all');
  setChoice(q<HTMLSelectElement>('.ovp-period'), f.period, f.period !== 'any');
  own.syncOverviewClis(f.clis);
  own.syncOverviewPlaces(f.place, inProject);
  q<HTMLButtonElement>('.ovp-reset-filters').disabled = !overviewFiltersActive(applied);

  // Sort.
  q<HTMLSelectElement>('.ovp-sort').value = prefs.sort.by;
  setPressed(q('.ovp-dir'), prefs.sort.dir === 'asc');

  // Group: how groups look only matters with groups; axis and fit only for carousels.
  const g = prefs.group;
  const grouped = g.by !== 'none';
  const carousels = grouped && g.display === 'carousels';
  q<HTMLSelectElement>('.ovp-group').value = g.by;
  const segValue: Record<string, string> = { display: g.display, axis: g.axis, fit: g.fit ? 'fit' : 'scroll' };
  for (const seg of el.querySelectorAll<HTMLElement>('.ovp-seg')) {
    const key = seg.dataset.pref as string;
    seg.hidden = key === 'display' ? !grouped : !carousels;
    for (const button of seg.querySelectorAll<HTMLElement>('button')) setPressed(button, button.dataset.value === segValue[key]);
  }

  // Layout: the numbers each layout uses; a card size the layout sets itself is switched off.
  const l = prefs.layout;
  q<HTMLSelectElement>('.ovp-layout').value = l.mode;
  setValue(q<HTMLInputElement>('.ovp-cols'), l.cols);
  setValue(q<HTMLInputElement>('.ovp-rows'), l.rows);
  q('.ovp-cols-field').hidden = !['grid-fit', 'grid-down'].includes(l.mode);
  q('.ovp-rows-field').hidden = !['grid-fit', 'grid-across'].includes(l.mode);
  const sizes: Record<string, [number, boolean]> = {
    '.ovp-card-width': [l.cardWidth, carousels || ['grid-across', 'columns'].includes(l.mode)],
    '.ovp-card-height': [l.cardHeight, carousels || ['grid-down', 'rows'].includes(l.mode)],
  };
  for (const [selector, [value, used]] of Object.entries(sizes)) {
    const slider = q<HTMLInputElement>(selector);
    if (activeElementInPage() !== slider) {
      slider.value = String(value);
      slider.parentElement!.querySelector('output')!.textContent = `${value} px`;
    }
    slider.disabled = !used;
    slider.closest('.ovp-field')!.classList.toggle('disabled', !used);
    slider.title = used ? '' : 'This layout sizes the cards to the page';
  }

  own.syncOverviewResults();
}

/** The CLI boxes (OverviewPanel draws them from overviewCliChoices), ticked as the filter says. */
function syncOverviewClis(chosen: string[]): void {
  const box = ovPanel.el!.querySelector('.ovp-clis')!;
  for (const input of box.querySelectorAll<HTMLInputElement>('input')) input.checked = chosen.includes(input.value);
}

/** The Place select (OverviewPanel draws its options from overviewPlaceChoices), set to the place chosen. */
function syncOverviewPlaces(place: OverviewPlace | undefined, inProject = false): void {
  const select = ovPanel.el!.querySelector<HTMLSelectElement>('.ovp-place')!;
  const { folders } = own.overviewPlaceChoices(place);
  // A project in one folder has no folder to choose between.
  const field = ovPanel.el!.querySelector<HTMLElement>('.ovp-place-field')!;
  field.hidden = inProject && folders.length < 2 && !place;
  field.querySelector('span')!.textContent = inProject ? 'Folder' : 'Place';
  select.value = own.overviewPlaceValue(place);
  select.classList.toggle('is-on', !!place);
}

/**
 * The bar under the search: "N results" and "Stop N running" as the page's
 * last render counted them (drawn after it: refreshOverviewTab and
 * setOverviewPrefs draw the page first), and "Restore N left out" when some are.
 */
function syncOverviewResults(): void {
  const bar = ovPanel.el!.querySelector<HTMLElement>('.ovp-results')!;
  const summary = overviewSearch ? own.overviewSearchSummary(overviewLastResults()) : null;
  bar.hidden = !overviewSearch || (!summary && overviewLeftOut.size === 0);
  if (bar.hidden) return;
  const count = bar.querySelector<HTMLElement>('.ovp-results-count')!;
  count.hidden = !summary;
  count.textContent = summary ? `${summary.count} result${summary.count === 1 ? '' : 's'}` : '';
  const restore = bar.querySelector<HTMLElement>('.ovp-restore')!;
  restore.hidden = overviewLeftOut.size === 0;
  restore.textContent = `Restore ${overviewLeftOut.size} left out`;
  const stop = bar.querySelector<HTMLElement>('.ovp-stop')!;
  stop.hidden = !summary || summary.running === 0;
  stop.textContent = `Stop ${summary?.running || 0} running`;
}

// ---- + New session ----

/** A folder's entry in the Sessions lists, or one made up for a folder just added. */
export function overviewFolderFor(projectPath: string): CachedFolder {
  return (cachedAllFolders() || []).find(folder => folder.projectPath === projectPath)
    || { projectPath, folder: encodeProjectPath(projectPath), sessions: [] };
}

/**
 * A folder's New session popover (dialogs.js), kept inside the window. It hangs
 * from its anchor's left edge, and the overview's buttons that open it (the
 * page header's "+ New session", a group's + and ⋯) are at the page's right
 * edge. It is laid out again once main has listed the CLIs, so it is watched.
 */
export function showOverviewNewSessionPopover(folder: CachedFolder, anchor: Element): void {
  showNewSessionPopover(folder as never, anchor as HTMLElement);
  const popover = typeof document !== 'undefined' ? queryInPage<HTMLElement>('.new-session-popover') : null;
  if (!popover) return;
  const keepInside = (): void => {
    const max = window.innerWidth - popover.offsetWidth - 8;
    if (parseFloat(popover.style.left) > max) popover.style.left = `${Math.max(8, max)}px`;
  };
  keepInside();
  new MutationObserver(keepInside).observe(popover, { childList: true, attributes: true, attributeFilter: ['style'] });
}

/** The projects of the menu: not done, starred first, then the busiest. */
function overviewMenuProjects(): ProjectInfo[] {
  const projects = projectTree()?.projects || [];
  const groups = projectListGroups(projects as never, { isSnoozed: flows().isProjectSnoozed as never, sortTime: projectSortTime }) as unknown as { starred: ProjectInfo[]; active: ProjectInfo[]; snoozed: ProjectInfo[] };
  return [...groups.starred, ...groups.active, ...groups.snoozed].slice(0, OVP_MENU_PROJECTS);
}

/** The folders of the menu: the ones with the latest activity. */
function overviewMenuFolders(): CachedFolder[] {
  const latest = (folder: CachedFolder): number => Math.max(0, ...(folder.sessions || []).map(session => sessionEventTime(session) || 0));
  return (cachedFolders() || []).filter(folder => folder.projectPath)
    .map(folder => ({ folder, time: latest(folder) }))
    .sort((a, b) => b.time - a.time)
    .slice(0, OVP_MENU_FOLDERS)
    .map(({ folder }) => folder);
}

/**
 * "+ New session" (the panel and the page's header): a project's CLIs, a
 * recent folder's, or a folder chosen now. A session started while the page is
 * open shows on it, in focus.
 */
export function showOverviewNewSession(anchor: Element): void {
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
        label: overviewFolderLabel(folder.projectPath as string),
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
  showContextMenu(items as never, { anchor });
}

// Every function the page calls by its name, and the ones this module calls through `own`.
const functions = {
  showOverviewTab, showOverviewSidebar, overviewPanelHost, overviewPanelShown, showOverviewPanelIn, hideOverviewPanelIn,
  refreshOverviewTab, refreshOverviewPanel, refreshOverviewResults, loadOverviewClis, overviewSearchIds, runOverviewSearch,
  setOverviewSearch: changeOverviewSearch, keepInOverviewSearch, followOverviewSearchRekey, rerunOverviewSearch, overviewSearchSummary,
  overviewLeaveOutItems, leaveOutOfOverviewSearch, stopOverviewResults, overviewCliChoices, overviewPlaceChoices,
  overviewPlaceValue, overviewPlaceFromValue, renderOverviewPanel, buildOverviewPanel, onOverviewNumber,
  onOverviewSlider, syncOverviewPanel, syncOverviewClis, syncOverviewPlaces, syncOverviewResults, overviewFolderFor,
  showOverviewNewSessionPopover, overviewMenuProjects, overviewMenuFolders, showOverviewNewSession,
};

/** The functions the calls between them go through: a test's world replaces one by assigning its name (testing/page-names). */
const own = { ...functions };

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
    OVP_SEARCH_DEBOUNCE_MS, OVP_MESSAGE_SEARCH_MIN, OVP_MENU_PROJECTS, OVP_MENU_FOLDERS, overviewLeftOut, overviewSearchKept,
    ovPanel, ...functions,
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
    get: (): OverviewSearch | null => overviewSearch,
    set: (next: OverviewSearch | null): void => { overviewSearch = next; },
  },
};

/** What session-overview-panel.js did when it loaded: its DOMContentLoaded listener. */
export function installOverviewPanel(): void {
  if (typeof document === 'undefined') return;
  document.addEventListener('DOMContentLoaded', onPageReady, { once: true });
}
