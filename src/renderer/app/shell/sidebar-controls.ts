// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's controls: the single entry point that draws the sidebar
// (refreshSidebar), the search results (what a search leaves out, the bar that
// counts and stops them), the archive toggle, the Sessions tab's combos, the
// re-sort button, the Task Manager and Global settings tabs, and the search box.
//
// Was legacy app.js lines 562-833 (R22a). Its state and elements (showArchived,
// sessionListPrefs, searchMatchIds, searchTitlesOnly, activeTab, searchInput,
// ...) are state.ts's; the other modules' functions are imported (R23c).
// confirmStopWork and stopRunningWork are the project flows' (projectFlows()),
// openSettingsViewer the Settings page's (settingsMain()), openProcessViewer the
// Task Manager's (processViewerMain()), projectsUi the Projects view's state.
import { createElement } from 'react';
import { mountIsland } from '../mount';
import { Icon } from '../../ui/Icon';
import type { AppProject, AppSession, SearchExcluded } from './state';
import { byIdInPage } from '../../views/sidebar/page-lookups';
import { app, el, searchExcluded, sessionBusyState } from './state';
import { getSidebarSearchShown, renderProjects } from '../../views/sidebar/sessions/render';
import { refreshProjectViews } from '../../views/project-page/routing';
import { filterFoldersForSearch, runningAmong, searchMatchesWithTitles, uniqueSessions } from '../../views/sidebar/search-results';
import { isSessionRunning } from '../../views/sidebar/sessions/model';
import { saveSessionListPrefs } from '../../views/sidebar/session-list';
import { setPlansSearchMatch } from '../../views/plans/controller';
import { renderFiles } from '../../views/files/files-view';
import { shortProjectPath } from '../../ui/utils';
import { loadProjects } from './projects';
import { ICONS } from '../../ui/icons';
import { refreshOverviewTab } from '../../views/overview/panel';
import { projectFlows } from '../../views/project-flows/island';
import { projectsUi } from '../../views/projects/helpers-island';
import { settingsMain } from '../../views/settings/SettingsPanel';
import { processViewerMain } from '../../views/task-manager/island';
import { searchActionsView } from './search-actions-view';

/** The icon a button of the sidebar shows (icons.js's markup, as React). */
function mountButtonIcon(button: HTMLElement, svg: string): void {
  mountIsland(button, createElement(Icon, { svg }), { sync: true });
}


interface RunningWork { sessions: AppSession[]; tasks: unknown[]; busy: AppSession[] }


// The search box's debounce timer.
let searchDebounceTimer: ReturnType<typeof setTimeout> | null = null;

// --- Single entry point for all sidebar renders ---
// resort=true: re-sort items by priority+time (use for user-initiated actions)
// resort=false (default): preserve existing DOM order, new items go to top
// `reason` is passed straight to the Projects tab: 'sessions' means only the
// session list moved, so the project page patches itself instead of rebuilding.
export function refreshSidebar({ resort = false, reason = 'project' }: { resort?: boolean; reason?: string } = {}): void {
  // When searching, always use all projects (search ignores archive filter)
  let projects = (app.searchMatchIds !== null)
    ? app.cachedAllProjects
    : (app.showArchived ? app.cachedAllProjects : app.cachedProjects);

  if (app.searchMatchIds !== null) {
    projects = filterFoldersForSearch(projects, {
      matchIds: app.searchMatchIds, projectPaths: app.searchMatchProjectPaths, excluded: searchExcluded.sessions,
    });
  }

  renderProjects(projects, resort);
  refreshProjectViews({ reason });
  updateSearchActions();
  refreshOverviewTab();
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
export function searchShownSessions(): AppSession[] {
  if (app.searchMatchIds === null) return [];
  if (app.activeTab === 'projects') return uniqueSessions((projectsUi().searchShown as AppSession[] | undefined) || []);
  if (app.activeTab === 'sessions') return uniqueSessions(getSidebarSearchShown() as unknown as AppSession[]);
  return [];
}

/** The bar under the search box: how many show, and Stop for the running ones. */
export function updateSearchActions(): void {
  const searching = app.searchMatchIds !== null && (app.activeTab === 'sessions' || app.activeTab === 'projects');
  const now = searchActionsView.get();
  // A search that ends only hides the bar: the elements keep their last text.
  if (!searching) { searchActionsView.set({ ...now, barHidden: true }); return; }
  const shown = searchShownSessions();
  const running = runningAmong(shown, isSessionRunning);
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
  const sessions = runningAmong(searchShownSessions(), isSessionRunning);
  if (!sessions.length) return;
  const busy = sessions.filter(s => sessionBusyState.get(s.sessionId) === true);
  const running = { sessions, tasks: [], busy };
  const query = el<HTMLInputElement>('searchInput').value.trim();
  if (!await projectFlows().confirmStopWork(null, running as never, { where: `matching "${query}"` })) return;
  await projectFlows().stopRunningWork(running as never);
  refreshSidebar();
}

// --- Session list combos: status, pinned, order, and "Group by folders" ---

/** Show the saved choices in the controls; a filter that hides sessions lights its combo. */
export function syncSessionListControls(): void {
  el<HTMLSelectElement>('sessionStatusSelect').value = app.sessionListPrefs.status as string;
  el<HTMLSelectElement>('sessionPinnedSelect').value = app.sessionListPrefs.pinned as string;
  el<HTMLSelectElement>('sessionOrderSelect').value = app.sessionListPrefs.order as string;
  el<HTMLInputElement>('groupFoldersToggle').checked = app.sessionListPrefs.groupByFolders as boolean;
  el<HTMLSelectElement>('sessionStatusSelect').classList.toggle('is-on', app.sessionListPrefs.status !== 'all');
  el<HTMLSelectElement>('sessionPinnedSelect').classList.toggle('is-on', app.sessionListPrefs.pinned !== 'all');
}

/** A choice changed: keep it, and sort again, as the buttons these replace did. */
export function changeSessionListPref(key: string, value: unknown): void {
  app.sessionListPrefs = { ...app.sessionListPrefs, [key]: value };
  saveSessionListPrefs(localStorage, app.sessionListPrefs as unknown as Parameters<typeof saveSessionListPrefs>[1]);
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
  if (searchDebounceTimer) { clearTimeout(searchDebounceTimer); searchDebounceTimer = null; }
  if (app.activeTab === 'sessions' || app.activeTab === 'projects') {
    app.searchMatchIds = null;
    app.searchMatchProjectPaths = null;
    resetSearchExclusions();
    refreshSidebar({ resort: true });
  } else if (app.activeTab === 'plans') {
    setPlansSearchMatch(null);
  } else if (app.activeTab === 'memory') {
    renderFiles();
  }
}

/** Every top-level function of this range, for the tests' page globals (testing/page-names/app/shell/install.ts). */
export const globals = {
  refreshSidebar, resetSearchExclusions, leaveOutOfSearch, updateSearchActions, stopSearchResults,
};

/** What app.js ran at load in lines 562-833, in order: the controls' listeners and their first sync. */
export function startSidebarControls(): void {
  (byIdInPage('search-stop-btn') as HTMLElement).addEventListener('click', () => stopSearchResults());
  (byIdInPage('search-restore-btn') as HTMLElement).addEventListener('click', () => {
    searchExcluded.sessions.clear();
    searchExcluded.projects.clear();
    refreshSidebar();
  });

  // --- Archive toggle ---
  mountButtonIcon(el('archiveToggle'), ICONS.archive(18));
  el('archiveToggle').addEventListener('click', () => {
    app.showArchived = !app.showArchived;
    el('archiveToggle').classList.toggle('active', app.showArchived);
    refreshSidebar({ resort: true });
  });

  el<HTMLSelectElement>('sessionStatusSelect').addEventListener('change', () => changeSessionListPref('status', el<HTMLSelectElement>('sessionStatusSelect').value));
  el<HTMLSelectElement>('sessionPinnedSelect').addEventListener('change', () => changeSessionListPref('pinned', el<HTMLSelectElement>('sessionPinnedSelect').value));
  el<HTMLSelectElement>('sessionOrderSelect').addEventListener('change', () => changeSessionListPref('order', el<HTMLSelectElement>('sessionOrderSelect').value));
  el<HTMLInputElement>('groupFoldersToggle').addEventListener('change', () => changeSessionListPref('groupByFolders', el<HTMLInputElement>('groupFoldersToggle').checked));
  syncSessionListControls();

  // --- Re-sort button ---
  el('resortBtn').addEventListener('click', () => {
    loadProjects({ resort: true });
  });

  // --- Global settings gear button ---
  mountButtonIcon(el('globalSettingsBtn'), ICONS.gear(18));
  el('globalSettingsBtn').addEventListener('click', () => {
    const settings = settingsMain();
    if (!settings) throw new TypeError('openSettingsViewer is not a function');
    settings.openSettingsViewer('global');
  });

  // --- Task Manager and Global settings: tabs of the strip that open a page in
  // the main area instead of changing the sidebar. Their tab stays lit while the
  // page is on screen, however it was closed. The Task Manager and Stats also
  // open in a window of their own, from their tooltip (sidebar-tips.js).
  mountButtonIcon(el('taskManagerTab'), ICONS.memory(18));
  el('taskManagerTab').addEventListener('click', () => {
    const viewer = processViewerMain();
    if (!viewer) throw new TypeError('openProcessViewer is not a function');
    viewer.open();
  });

  // Clicked again while already on screen, after another tab took the underline.
  for (const tab of [el('taskManagerTab'), el('globalSettingsBtn')]) {
    tab.addEventListener('click', () => { if (tab.classList.contains('open')) tab.classList.add('selected'); });
  }
  lightWhileShown(el('taskManagerTab'), el('processViewer'));
  // The same page holds a project's settings, which are not this tab's.
  lightWhileShown(el('globalSettingsBtn'), el('settingsViewer'), () => el('settingsViewer').dataset.scope === 'global');

  // --- Search (debounced, per-tab FTS) ---
  // (searchDebounceTimer: this module's; searchTitlesOnly: state.ts.)

  // Load persisted preference
  (async () => {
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

  el('searchClear').addEventListener('click', () => {
    clearSearch();
    el<HTMLInputElement>('searchInput').focus();
  });

  el<HTMLInputElement>('searchInput').addEventListener('input', () => {
    // Toggle clear button visibility
    el('searchBar').classList.toggle('has-query', el<HTMLInputElement>('searchInput').value.length > 0);

    if (searchDebounceTimer) clearTimeout(searchDebounceTimer);
    searchDebounceTimer = setTimeout(async () => {
      searchDebounceTimer = null;
      const query = el<HTMLInputElement>('searchInput').value.trim();

      if (!query) {
        clearSearch();
        return;
      }

      try {
        if (app.activeTab === 'sessions' || app.activeTab === 'projects') {
          const results = await window.api.search('session', query, app.searchTitlesOnly) as { id: string }[];
          // The index has no terminals and no session without a transcript yet,
          // so those are found by the title their row shows.
          app.searchMatchIds = searchMatchesWithTitles(results.map(r => r.id), app.cachedAllProjects, query);
          resetSearchExclusions(query);
          // When title-only, also match project names
          app.searchMatchProjectPaths = null;
          if (app.searchTitlesOnly) {
            const lowerQ = query.toLowerCase();
            for (const p of app.cachedAllProjects) {
              const shortName = shortProjectPath(p.projectPath);
              if (shortName.toLowerCase().includes(lowerQ)) {
                if (!app.searchMatchProjectPaths) app.searchMatchProjectPaths = new Set();
                app.searchMatchProjectPaths.add(p.projectPath);
              }
            }
          }
          refreshSidebar({ resort: true });
        } else if (app.activeTab === 'plans') {
          // The plan's Group, Filter and Sort apply to what the search found.
          const results = await window.api.search('plan', query, app.searchTitlesOnly) as { id: string }[];
          setPlansSearchMatch(new Set(results.map(r => r.id)));
        } else if (app.activeTab === 'memory') {
          // The Files tab: agent files and the files opened in the 
          const [agentResults, openedResults] = await Promise.all([
            window.api.search('memory', query, app.searchTitlesOnly),
            window.api.search('opened', query, app.searchTitlesOnly),
          ]) as { id: string }[][];
          const matchIds = new Set([...agentResults, ...openedResults].map(r => r.id));
          renderFiles(matchIds);
        }
      } catch {
        if (app.activeTab === 'sessions' || app.activeTab === 'projects') {
          app.searchMatchIds = null;
          app.searchMatchProjectPaths = null;
          resetSearchExclusions();
          refreshSidebar({ resort: true });
        }
      }
    }, 200);
  });
}
