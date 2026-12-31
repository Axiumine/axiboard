// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands between the search field and the lists: the two views of the one list of projects and sessions, with
// "Projects without sessions", the filters of the sessions and their New button, and the switch between Files and Plans.
import { EMPTY_LABEL, type ListView } from '../../../../shared/src/one-list';
import { sessionFiltersActive } from '../../views/sidebar/session-list';
import { emptyProjects, listState, setListState, shownView } from '../../views/sidebar/list-view';
import { queryAllInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { tabFigures } from '../../views/sidebar/tab-figures';
import { app, el } from './state';

/** The tabs with the list of projects and sessions under them: its own, and the pages that leave it there. */
export const isListTab = (tab: string): boolean => tab === 'projects' || tab === 'sessions' || tab === 'stats';
const isFileTab = (tab: string): boolean => tab === 'memory' || tab === 'plans';

const show = (selector: string, shown: boolean): void => {
  const element = queryInPage(selector);
  if (element) element.hidden = !shown;
};

function paintViewButtons(view: ListView): void {
  for (const button of queryAllInPage<HTMLElement>('#view-switch [data-view]')) {
    button.classList.toggle('on', button.dataset.view === view);
    button.setAttribute('aria-pressed', String(button.dataset.view === view));
  }
}

/** The button of the filters says so when one of them hides or adds something, also while they are closed. */
export function paintFilterMark(): void {
  const button = queryInPage('#list-filters-btn');
  if (!button) return;
  const { filtersOpen } = listState.get();
  button.classList.toggle('is-on', sessionFiltersActive(app.sessionListPrefs) || app.showArchived);
  button.setAttribute('aria-expanded', String(filtersOpen));
}

/** Which of the lists are in sight, for the view chosen. */
function paintLists(view: ListView): void {
  const all = view === 'sessions';
  queryInPage('#sidebar')?.classList.toggle('all-sessions', all);
  el('sidebarContent').style.display = all ? '' : 'none';
  // By project, the list; with all the sessions, the projects that have none, under them.
  el('projectsContent').style.display = '';
  el('sessionFilters').style.display = all && listState.get().filtersOpen ? '' : 'none';
}

/** Draws the switch and the lists as the tab and the choices say. */
export function paintListSwitch(): void {
  const list = isListTab(app.activeTab);
  show('#list-switch', list || isFileTab(app.activeTab));
  show('#list-choices', list);
  show('#files-switch', isFileTab(app.activeTab));
  if (!list) return;
  const view = shownView();
  paintViewButtons(view);
  paintLists(view);
  paintFilterMark();
  show('#list-filters-btn', view === 'sessions');
  show('#new-session-btn', view === 'sessions');
  const box = queryInPage('#empty-projects-toggle');
  if (box && 'checked' in box) box.checked = listState.get().showsEmpty;
}

function paintEmptyCount(): void {
  const count = queryInPage('#empty-projects-count');
  if (count) count.textContent = emptyProjects.get() ? String(emptyProjects.get()) : '';
}

function paintFileCounts(): void {
  const { files = '', plans = '' } = tabFigures.get();
  const set = (selector: string, text: string): void => {
    const element = queryInPage(selector);
    if (element) element.textContent = text;
  };
  set('#files-switch-count', files);
  set('#plans-switch-count', plans);
}

export interface ListSwitchActions {
  /** The lists are drawn again. */
  redraw: () => void;
  newSession: (anchor: HTMLElement) => void;
}

export function wireListSwitch({ redraw, newSession }: ListSwitchActions): void {
  const label = queryInPage('#empty-projects-label');
  if (label) label.textContent = EMPTY_LABEL;
  for (const button of queryAllInPage<HTMLElement>('#view-switch [data-view]')) {
    button.addEventListener('click', () => {
      setListState({ view: button.dataset.view === 'sessions' ? 'sessions' : 'projects' });
    });
  }
  queryInPage('#empty-projects-toggle')?.addEventListener('change', (event) => {
    setListState({ showsEmpty: event.currentTarget instanceof HTMLInputElement && event.currentTarget.checked });
  });
  queryInPage('#list-filters-btn')?.addEventListener('click', () => {
    setListState({ filtersOpen: !listState.get().filtersOpen });
  });
  const added = queryInPage('#new-session-btn');
  added?.addEventListener('click', () => newSession(added));
  // A choice made here, or by a shortcut: the switch says it, and the lists are drawn again when it changes them.
  let shown = listState.get();
  listState.subscribe(() => {
    const before = shown;
    shown = listState.get();
    paintListSwitch();
    if (before.view !== shown.view || before.showsEmpty !== shown.showsEmpty) redraw();
  });
  emptyProjects.subscribe(paintEmptyCount);
  tabFigures.subscribe(paintFileCounts);
  paintEmptyCount();
  paintFileCounts();
}
