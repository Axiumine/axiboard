// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's controls: the single entry point that draws the sidebar
// (refreshSidebar), the search results (what a search leaves out, the bar that
// counts and stops them), the archive toggle, the Sessions tab's combos, the
// re-sort button, the Task Manager and Global settings tabs, and the search box.
//
// Was legacy app.js lines 562-833 (R22a). Its state and elements (showArchived,
// sessionListPrefs, searchMatchIds, searchTitlesOnly, activeTab, searchInput,
// ...) are state.ts's; the other modules' functions are imported (R23c), or
// given (SidebarPage).
// confirmStopWork and stopRunningWork are the project flows' (projectFlows()),
// openSettingsViewer the Settings page's (settingsMain()), openProcessViewer the
// Task Manager's (processViewerMain()), projectsUi the Projects view's state.
import { createElement } from 'react';
import { mountIsland } from '../mount';
import { Icon } from '../../ui/Icon';
import type { FlowSession } from '../../views/project-flows/flows-env';
import { app, el, pageElement, searchExcluded, sessionBusyState } from './state';
import { filterFoldersForSearch, runningAmong, searchMatchesWithTitles, uniqueSessions } from '../../views/sidebar/search-results';
import { saveSessionListPrefs } from '../../views/sidebar/session-list';
import { renderFiles } from '../../views/files/files-view';
import { shortProjectPath } from '../../ui/utils';
import { loadProjects } from './projects';
import { ICONS } from '../../ui/icons';
import { projectFlows } from '../../views/project-flows/island';
import { projectsUi } from '../../views/projects/helpers-island';
import { searchActionsView } from './search-actions-view';
import { sidebarPage } from './seams';
import { setAgentQuery } from '../../views/agent-profiles/agents-view-state';

/** The icon a button of the sidebar shows (icons.js's markup, as React). */
function mountButtonIcon(button: HTMLElement, svg: string): void {
  mountIsland(button, createElement(Icon, { svg }), { sync: true });
}

// The search box's debounce timer.
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

// --- Single entry point for all sidebar renders ---
// resort=true: re-sort items by priority+time (use for user-initiated actions)
// resort=false (default): preserve existing DOM order, new items go to top
// `reason` is passed straight to the Projects tab: 'sessions' means only the
// session list moved, so the project page patches itself instead of rebuilding.
export function refreshSidebar({ resort = false, reason = 'project' }: { resort?: boolean; reason?: string } = {}): void {
  // When searching, always use all projects (search ignores archive filter)
  let projects = app.searchMatchIds !== null ? app.cachedAllProjects : app.showArchived ? app.cachedAllProjects : app.cachedProjects;

  if (app.searchMatchIds !== null) {
    projects = filterFoldersForSearch(projects, {
      matchIds: app.searchMatchIds,
      projectPaths: app.searchMatchProjectPaths,
      excluded: searchExcluded.sessions,
    });
  }

  sidebarPage.sessionsRender.renderProjects(projects, resort);
  sidebarPage.routing.refreshProjectViews({ reason });
  updateSearchActions();
  sidebarPage.overviewPanel.refreshOverviewTab();
}

// --- Search results: leave some out, stop the rest ---

/** A new query starts with nothing left out; the same query keeps what was. */
export function resetSearchExclusions(query: string | null = null): void {
  if (searchExcluded.query === query) return;
  searchExcluded.query = query;
  searchExcluded.sessions.clear();
  searchExcluded.projects.clear();
}

/** The X on a result: gone from this search only, never stopped or archived. */
export function leaveOutOfSearch({ sessionId, projectId }: { sessionId?: string; projectId?: string }): void {
  if (sessionId) searchExcluded.sessions.add(sessionId);
  if (projectId) searchExcluded.projects.add(projectId);
  refreshSidebar();
}

/** The sessions the current search shows in the visible tab, once each. */
export function searchShownSessions(): FlowSession[] {
  if (app.searchMatchIds === null) return [];
  if (app.activeTab === 'projects') return uniqueSessions<FlowSession>(projectsUi().searchShown || []);
  if (app.activeTab === 'sessions') return uniqueSessions<FlowSession>(sidebarPage.sessionsRender.getSidebarSearchShown());
  return [];
}

/** The bar under the search box: how many show, and Stop for the running ones. */
export function updateSearchActions(): void {
  const searching = app.searchMatchIds !== null && (app.activeTab === 'sessions' || app.activeTab === 'projects');
  const now = searchActionsView.get();
  // A search that ends only hides the bar: the elements keep their last text.
  if (!searching) {
    searchActionsView.set({ ...now, barHidden: true });
    return;
  }
  const shown = searchShownSessions();
  const running = runningAmong(shown, sidebarPage.sessionsModel.isSessionRunning);
  const leftOut = searchExcluded.sessions.size + searchExcluded.projects.size;
  searchActionsView.set({
    barHidden: false,
    details: {
      count: `${shown.length} session${shown.length === 1 ? '' : 's'}`,
      restoreHidden: !leftOut,
      restoreText: `${leftOut} left out`,
      restoreTitle: 'Bring back what was left out of this search',
      stopDisabled: !running.length,
      stopText: running.length ? `Stop ${running.length} running` : 'None running',
      stopTitle: running.length ? 'Stop the running sessions shown' : 'No session shown is running',
    },
  });
}

/** Stop every running session the search shows, after one confirmation. */
export async function stopSearchResults(): Promise<void> {
  const sessions = runningAmong(searchShownSessions(), sidebarPage.sessionsModel.isSessionRunning);
  if (!sessions.length) return;
  const busy = sessions.filter((s) => sessionBusyState.get(s.sessionId) === true);
  const running = { sessions, tasks: [], busy };
  const query = el<HTMLInputElement>('searchInput').value.trim();
  if (!(await projectFlows().confirmStopWork(null, running, { where: `matching "${query}"` }))) return;
  await projectFlows().stopRunningWork(running);
  refreshSidebar();
}

// --- Session list combos: status, pinned, order, and "Group by folders" ---

/** Show the saved choices in the controls; a filter that hides sessions lights its combo. */
export function syncSessionListControls(): void {
  el<HTMLSelectElement>('sessionStatusSelect').value = app.sessionListPrefs.status;
  el<HTMLSelectElement>('sessionPinnedSelect').value = app.sessionListPrefs.pinned;
  el<HTMLSelectElement>('sessionOrderSelect').value = app.sessionListPrefs.order;
  el<HTMLInputElement>('groupFoldersToggle').checked = app.sessionListPrefs.groupByFolders;
  el<HTMLSelectElement>('sessionStatusSelect').classList.toggle('is-on', app.sessionListPrefs.status !== 'all');
  el<HTMLSelectElement>('sessionPinnedSelect').classList.toggle('is-on', app.sessionListPrefs.pinned !== 'all');
}

/** A choice changed: keep it, and sort again, as the buttons these replace did. */
export function changeSessionListPref(key: string, value: unknown): void {
  app.sessionListPrefs = { ...app.sessionListPrefs, [key]: value };
  saveSessionListPrefs(localStorage, app.sessionListPrefs);
  syncSessionListControls();
  refreshSidebar({ resort: true });
}

// A page coming on screen takes the strip's underline ('selected'), as a
// clicked tab does; another tab of the strip clicked, or the page gone, gives
// it back (the tab switching below).
export function lightWhileShown(tab: HTMLElement | null, page: HTMLElement | null, isOwn: () => boolean = () => true): void {
  if (!tab || !page) return;
  const update = (): void => {
    const shown = page.style.display !== 'none' && isOwn();
    if (shown && !tab.classList.contains('open')) tab.classList.add('selected');
    if (!shown) tab.classList.remove('selected');
    tab.classList.toggle('open', shown);
  };
  new MutationObserver(update).observe(page, { attributes: true, attributeFilter: ['style', 'data-scope'] });
  update();
}

export function clearSearch(): void {
  el<HTMLInputElement>('searchInput').value = '';
  el('searchBar').classList.remove('has-query');
  if (searchDebounceTimer) {
    clearTimeout(searchDebounceTimer);
    searchDebounceTimer = null;
  }
  if (app.activeTab === 'sessions' || app.activeTab === 'projects') {
    app.searchMatchIds = null;
    app.searchMatchProjectPaths = null;
    resetSearchExclusions();
    refreshSidebar({ resort: true });
  } else if (app.activeTab === 'plans') {
    sidebarPage.plans.setPlansSearchMatch(null);
  } else if (app.activeTab === 'memory') {
    renderFiles();
  } else if (app.activeTab === 'agents') {
    setAgentQuery('');
  }
}

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = {
  refreshSidebar,
  resetSearchExclusions,
  leaveOutOfSearch,
  updateSearchActions,
  stopSearchResults,
};

function wireSearchResultButtons(): void {
  pageElement('search-stop-btn').addEventListener('click', () => stopSearchResults());
  pageElement('search-restore-btn').addEventListener('click', () => {
    searchExcluded.sessions.clear();
    searchExcluded.projects.clear();
    refreshSidebar();
  });
}

function wireArchiveToggle(): void {
  mountButtonIcon(el('archiveToggle'), ICONS.archive(18));
  el('archiveToggle').addEventListener('click', () => {
    app.showArchived = !app.showArchived;
    el('archiveToggle').classList.toggle('active', app.showArchived);
    refreshSidebar({ resort: true });
  });
}

function wireSessionCombos(): void {
  el<HTMLSelectElement>('sessionStatusSelect').addEventListener('change', () => changeSessionListPref('status', el<HTMLSelectElement>('sessionStatusSelect').value));
  el<HTMLSelectElement>('sessionPinnedSelect').addEventListener('change', () => changeSessionListPref('pinned', el<HTMLSelectElement>('sessionPinnedSelect').value));
  el<HTMLSelectElement>('sessionOrderSelect').addEventListener('change', () => changeSessionListPref('order', el<HTMLSelectElement>('sessionOrderSelect').value));
  el<HTMLInputElement>('groupFoldersToggle').addEventListener('change', () => changeSessionListPref('groupByFolders', el<HTMLInputElement>('groupFoldersToggle').checked));
  syncSessionListControls();
}

/**
 * The Task Manager and Global settings: tabs of the strip that open a page in the main area instead of changing the
 * sidebar. Their tab stays lit while the page is on screen, however it was closed. The Task Manager and Stats also
 * open in a window of their own, from their tooltip (sidebar-tips.js).
 */
function wirePageTabs(): void {
  // --- Global settings gear button ---
  mountButtonIcon(el('globalSettingsBtn'), ICONS.gear(15));
  el('globalSettingsBtn').addEventListener('click', () => {
    const settings = sidebarPage.settings.settingsMain();
    if (!settings) throw new TypeError('openSettingsViewer is not a function');
    void settings.openSettingsViewer('global');
  });

  mountButtonIcon(el('taskManagerTab'), ICONS.memory(15));
  el('taskManagerTab').addEventListener('click', () => {
    const viewer = sidebarPage.taskManager.processViewerMain();
    if (!viewer) throw new TypeError('openProcessViewer is not a function');
    viewer.open();
  });

  // Clicked again while already on screen, after another tab took the underline.
  for (const tab of [el('taskManagerTab'), el('globalSettingsBtn')]) {
    tab.addEventListener('click', () => {
      if (tab.classList.contains('open')) tab.classList.add('selected');
    });
  }
  lightWhileShown(el('taskManagerTab'), el('processViewer'));
  // The same page holds a project's settings, which are not this tab's.
  lightWhileShown(el('globalSettingsBtn'), el('settingsViewer'), () => el('settingsViewer').dataset.scope === 'global');
}

/** The "Search titles only" toggle, with the saved choice. */
function wireSearchTitles(): void {
  // Load persisted preference
  void (async () => {
    const saved = await window.api.getSetting('searchTitlesOnly');
    if (saved) {
      app.searchTitlesOnly = true;
      el('searchTitlesToggle').classList.add('active');
    }
  })();

  el('searchTitlesToggle').addEventListener('click', async () => {
    app.searchTitlesOnly = !app.searchTitlesOnly;
    el('searchTitlesToggle').classList.toggle('active', app.searchTitlesOnly);
    await window.api.setSetting('searchTitlesOnly', app.searchTitlesOnly);
    // Re-run current search if there's a query
    const query = el<HTMLInputElement>('searchInput').value.trim();
    if (query) {
      el<HTMLInputElement>('searchInput').dispatchEvent(new Event('input'));
    }
  });
}

/** When title-only, the projects whose name matches show too; null when none does. */
function projectsNamed(query: string): Set<string> | null {
  const lowerQ = query.toLowerCase();
  let paths: Set<string> | null = null;
  for (const p of app.cachedAllProjects) {
    if (shortProjectPath(p.projectPath).toLowerCase().includes(lowerQ)) {
      if (!paths) paths = new Set();
      paths.add(p.projectPath);
    }
  }
  return paths;
}

async function searchSessions(query: string): Promise<void> {
  const results = await window.api.search('session', query, app.searchTitlesOnly);
  // The index has no terminals and no session without a transcript yet,
  // so those are found by the title their row shows.
  app.searchMatchIds = searchMatchesWithTitles(
    results.map((r) => r.id),
    app.cachedAllProjects,
    query,
  );
  resetSearchExclusions(query);
  app.searchMatchProjectPaths = app.searchTitlesOnly ? projectsNamed(query) : null;
  refreshSidebar({ resort: true });
}

/** The plan's Group, Filter and Sort apply to what the search found. */
async function searchPlans(query: string): Promise<void> {
  const results = await window.api.search('plan', query, app.searchTitlesOnly);
  sidebarPage.plans.setPlansSearchMatch(new Set(results.map((r) => r.id)));
}

/** The Files tab: agent files and the files opened in the app. */
async function searchFiles(query: string): Promise<void> {
  const [agentResults, openedResults] = await Promise.all([window.api.search('memory', query, app.searchTitlesOnly), window.api.search('opened', query, app.searchTitlesOnly)]);
  const matchIds = new Set([...agentResults, ...openedResults].map((r) => r.id));
  renderFiles(matchIds);
}

/** The search of the tab on show, for what the box holds once the typing paused. */
async function runSearch(): Promise<void> {
  searchDebounceTimer = null;
  const query = el<HTMLInputElement>('searchInput').value.trim();

  if (!query) {
    clearSearch();
    return;
  }

  try {
    if (app.activeTab === 'sessions' || app.activeTab === 'projects') await searchSessions(query);
    else if (app.activeTab === 'plans') await searchPlans(query);
    else if (app.activeTab === 'memory') await searchFiles(query);
    else if (app.activeTab === 'agents') setAgentQuery(query);
  } catch {
    if (app.activeTab === 'sessions' || app.activeTab === 'projects') {
      app.searchMatchIds = null;
      app.searchMatchProjectPaths = null;
      resetSearchExclusions();
      refreshSidebar({ resort: true });
    }
  }
}

/** The search box: its clear button and the debounced search, per tab. */
function wireSearchBox(): void {
  el('searchClear').addEventListener('click', () => {
    clearSearch();
    el<HTMLInputElement>('searchInput').focus();
  });

  el<HTMLInputElement>('searchInput').addEventListener('input', () => {
    // Toggle clear button visibility
    el('searchBar').classList.toggle('has-query', el<HTMLInputElement>('searchInput').value.length > 0);

    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(runSearch, 200);
  });
}

/** What app.js ran at load in lines 562-833, in order: the controls' listeners and their first sync. */
export function startSidebarControls(): void {
  wireSearchResultButtons();
  // --- Archive toggle ---
  wireArchiveToggle();
  wireSessionCombos();

  // --- Re-sort button ---
  el('resortBtn').addEventListener('click', () => {
    void loadProjects({ resort: true });
  });

  wirePageTabs();

  // --- Search (debounced, per-tab FTS) ---
  // (searchDebounceTimer: this module's; searchTitlesOnly: state.ts.)
  wireSearchTitles();
  wireSearchBox();
}
