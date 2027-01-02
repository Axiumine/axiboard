// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// What stands over the lists: the three views of the one list of projects and sessions, with the filters of the sessions
// and the projects without sessions, the button that adds a project or a session, and the switch between Files and Plans.
import { emptyWords, isListView, type ListView } from '../../../../shared/src/one-list';
import { showContextMenu } from '../../ui/context-menu';
import { sessionFiltersActive } from '../../views/sidebar/session-list';
import { emptyProjects, listState, setListState, shownView } from '../../views/sidebar/list-view';
import { queryAllInPage, queryInPage } from '../../views/sidebar/page-lookups';
import { tabFigures } from '../../views/sidebar/tab-figures';
import { listTab } from './list-in-sight';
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
  const all = view !== 'projects';
  const sidebar = queryInPage('#sidebar');
  sidebar?.classList.toggle('all-sessions', all);
  sidebar?.classList.toggle('by-agent', view === 'agents');
  el('sidebarContent').style.display = all ? '' : 'none';
  // By project, the list; by agent or with all the sessions, the projects that have none, under them.
  el('projectsContent').style.display = '';
  el('sessionFilters').style.display = all && listState.get().filtersOpen ? '' : 'none';
}

/** Draws the switch and the lists as the tab and the choices say. */
export function paintListSwitch(): void {
  const tab = listTab();
  const list = isListTab(tab);
  show('#list-switch', list || isFileTab(tab));
  show('#list-choices', list);
  show('#files-switch', isFileTab(tab));
  if (!list) return;
  const view = shownView();
  paintViewButtons(view);
  paintLists(view);
  paintFilterMark();
  show('#list-filters-btn', view !== 'projects');
  paintNewButton(view);
  paintEmpties();
}

/** By project, the button adds a project; over sessions, a project or a session. */
function paintNewButton(view: ListView): void {
  const button = queryInPage('#proj-new-btn');
  if (!button) return;
  const label = view === 'projects' ? 'New project' : 'New project or session';
  button.title = label;
  button.setAttribute('aria-label', label);
  if (view === 'projects') button.removeAttribute('aria-haspopup');
  else button.setAttribute('aria-haspopup', 'menu');
}

/** The number of the projects without sessions, and whether they are listed: nothing when every project has one. */
function paintEmpties(): void {
  const count = emptyProjects.get();
  const { showsEmpty } = listState.get();
  show('#empty-projects', count > 0);
  const label = queryInPage('#empty-projects');
  if (label) label.title = emptyWords(count, showsEmpty);
  const number = queryInPage('#empty-projects-count');
  if (number) number.textContent = String(count);
  const box = queryInPage('#empty-projects-toggle');
  if (box && 'checked' in box) box.checked = showsEmpty;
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
  newProject: () => void;
  newSession: (anchor: HTMLElement) => void;
}

/** The button at the end of the first row: a new project, or the choice between one and a session. */
function wireNewButton({ newProject, newSession }: ListSwitchActions): void {
  const button = queryInPage('#proj-new-btn');
  button?.addEventListener('click', () => {
    if (shownView() === 'projects') {
      newProject();
      return;
    }
    const items = [
      { label: 'New project', onClick: newProject },
      { label: 'New session', onClick: () => newSession(button) },
    ];
    showContextMenu(items, { anchor: button });
  });
}

export function wireListSwitch(actions: ListSwitchActions): void {
  const { redraw } = actions;
  for (const button of queryAllInPage<HTMLElement>('#view-switch [data-view]')) {
    button.addEventListener('click', () => {
      const { view } = button.dataset;
      if (isListView(view)) setListState({ view });
    });
  }
  queryInPage('#empty-projects-toggle')?.addEventListener('change', (event) => {
    setListState({ showsEmpty: event.currentTarget instanceof HTMLInputElement && event.currentTarget.checked });
  });
  queryInPage('#list-filters-btn')?.addEventListener('click', () => {
    setListState({ filtersOpen: !listState.get().filtersOpen });
  });
  wireNewButton(actions);
  // A choice made here, or by a shortcut: the switch says it, and the lists are drawn again when it changes them.
  let shown = listState.get();
  listState.subscribe(() => {
    const before = shown;
    shown = listState.get();
    paintListSwitch();
    if (before.view !== shown.view || before.showsEmpty !== shown.showsEmpty) redraw();
  });
  emptyProjects.subscribe(paintEmpties);
  tabFigures.subscribe(paintFileCounts);
  paintEmpties();
  paintFileCounts();
}
