// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What the sidebar shows under its strip: the list of a tab with the search and the filters that go with it, and nothing of
// the page. tabs.ts adds the page of the tab picked, compact.ts shows a list by itself over the page.
import { queryAllInPage } from '../../views/sidebar/page-lookups';
import { loadFiles } from '../../views/files/files-view';
import { loadPlans } from '../../views/plans/controller';
import { renderProjectList } from '../../views/projects/list-render';
import { maybe } from '../../../common/maybe';
import { isListTab, paintListSwitch } from './list-switch';
import { resetSearchExclusions, updateSearchActions } from './sidebar-controls';
import { listTab } from './list-in-sight';
import { forgetSearch } from './sidebar-search';
import { loadProjects } from './projects';
import { LAST_TAB_KEY, REMEMBERED_TABS, app, el } from './state';

/** Clear search on tab switch. */
export function clearTabSearch(): void {
  el('searchInput').value = '';
  el('searchBar').classList.remove('has-query');
  app.searchMatchIds = null;
  app.searchMatchProjectPaths = null;
  forgetSearch();
  resetSearchExclusions();
  updateSearchActions();
}

/** The icons that stay lit under the tab of the key: the list stays with the Terminals and with Stats, and Plans is in Files. */
const LIT_WITH: Partial<Record<string, string>> = { sessions: 'projects', stats: 'projects', plans: 'memory' };

/** Lights the tab picked, in the strip and in the switch over its list. */
export function lightTabs(tabName: string): void {
  const litWith = LIT_WITH[tabName];
  queryAllInPage<HTMLElement>('.sidebar-tab').forEach((tab) => {
    const { tab: name } = tab.dataset;
    // The Task Manager, the notifications and Settings are pages: they name no tab, and are lit by their own page.
    // Files and Plans, over their list, say which of the two it is, also while it is looked at over another page.
    const lit = tab.closest('.list-seg') ? name === listTab() : name === tabName || (!!name && name === litWith);
    tab.classList.toggle('active', lit);
  });
}

/** 'sessions' is the Terminals tab; the name it is remembered by tells it apart from the list of sessions of before. */
export function rememberTab(tabName: string): void {
  if (!REMEMBERED_TABS.includes(tabName)) return;
  try {
    localStorage.setItem(LAST_TAB_KEY, tabName === 'sessions' ? 'terminals' : tabName);
  } catch {
    // Storage that refuses: the tab is not remembered for the next start.
  }
}

/** Hide all sidebar content areas, before the picked tab shows its own. */
function hideSidebarAreas(tabName: string): void {
  el('sidebarContent').style.display = 'none';
  el('projectsContent').style.display = 'none';
  el('plansContent').style.display = 'none';
  el('agentsContent').style.display = 'none';
  el('memoryContent').style.display = 'none';
  if (maybe(el('filesFilters'))) el('filesFilters').style.display = 'none';
  if (maybe(el('plansFilters'))) el('plansFilters').style.display = 'none';
  el('sessionFilters').style.display = 'none';
  el('searchBar').style.display = 'none';
  // The grouping combo beside the field belongs to the list of projects and sessions.
  el('searchBar').classList.remove('with-group', 'with-order');
  // So does the box at its foot that asks for a star (views/star).
  const donateBar = el('donateBar') as HTMLElement | null;
  if (donateBar) donateBar.hidden = !isListTab(tabName);
}

/** The one list of projects and sessions, under its search field. */
export function showSidebarList(): void {
  el('searchBar').style.display = '';
  el('searchBar').classList.add('with-group');
  el('searchInput').placeholder = 'Search projects and sessions';
  lightTabs(app.activeTab);
  paintListSwitch();
}

/** The list, drawn again, read anew first when something changed while it was away; then `then`. */
function showList(then: () => void): void {
  showSidebarList();
  if (app.projectsChangedWhileAway) {
    app.projectsChangedWhileAway = false;
    void loadProjects().then(then);
  } else {
    renderProjectList();
    then();
  }
}

function showPlansList(): void {
  el('searchBar').style.display = '';
  el('searchInput').placeholder = 'Search plans...';
  if (maybe(el('plansFilters'))) el('plansFilters').style.display = '';
  el('plansContent').style.display = '';
  void loadPlans();
}

function showAgentsList(): void {
  el('searchBar').style.display = '';
  // The order of the agents sits beside the field, as the grouping of the Projects tab does.
  el('searchBar').classList.add('with-order');
  el('searchInput').placeholder = 'Search agents...';
  el('agentsContent').style.display = '';
}

/** The Files tab (files-view.js): agent files, opened and pinned files. */
function showFilesList(): void {
  el('searchBar').style.display = '';
  el('searchInput').placeholder = 'Search files...';
  if (maybe(el('filesFilters'))) el('filesFilters').style.display = '';
  el('memoryContent').style.display = '';
  void loadFiles();
}

let drawn = '';

/** Whether two tabs have the same list under them. */
export const sameList = (one: string, other: string): boolean => one === other || (isListTab(one) && isListTab(other));

/** The tab whose list was shown last. */
export const drawnTab = (): string => drawn;

/** The list of a tab; `then`, once it is drawn, what goes with that of the projects. */
export function showListOf(tabName: string, then: () => void = () => undefined): void {
  drawn = tabName;
  hideSidebarAreas(tabName);
  if (isListTab(tabName)) showList(then);
  else if (tabName === 'plans') showPlansList();
  else if (tabName === 'agents') showAgentsList();
  else if (tabName === 'memory') showFilesList();
  paintListSwitch();
}
