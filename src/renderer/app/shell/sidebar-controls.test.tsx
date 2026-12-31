// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's controls: the one draw, the search results (left out, counted, stopped), the session-list combos and the
// tab lights (startSidebarControls: sidebar-controls.start.test.tsx). The views it draws through are doubles; state, search-results,
// the search bar's state and the page lookups are the real ones.
import { setListState } from '../../views/sidebar/list-view';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, instance, must } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  renderProjects: vi.fn<typeof import('../../views/sidebar/sessions/render').renderProjects>(),
  getSidebarSearchShown: vi.fn(),
  refreshProjectViews: vi.fn(),
  isSessionRunning: vi.fn(),
  saveSessionListPrefs: vi.fn(),
  setPlansSearchMatch: vi.fn(),
  renderFiles: vi.fn(),
  loadProjects: vi.fn(),
  refreshOverviewTab: vi.fn(),
  confirmStopWork: vi.fn(),
  stopRunningWork: vi.fn(),
  projectsUi: vi.fn(),
  settingsMain: vi.fn(),
  processViewerMain: vi.fn(),
}));

vi.mock('../../views/sidebar/sessions/render', () => ({ renderProjects: doubles.renderProjects, getSidebarSearchShown: doubles.getSidebarSearchShown }));
vi.mock('../../views/project-page/routing', () => ({ refreshProjectViews: doubles.refreshProjectViews }));
vi.mock('../../views/sidebar/sessions/model', () => ({ isSessionRunning: doubles.isSessionRunning }));
vi.mock('../../views/sidebar/session-list', () => ({ saveSessionListPrefs: doubles.saveSessionListPrefs, loadSessionListPrefs: () => ({ status: 'all', pinned: 'all', order: 'recent', groupByFolders: false }) }));
vi.mock('../../views/plans/controller', () => ({ setPlansSearchMatch: doubles.setPlansSearchMatch }));
vi.mock('../../views/files/files-view', () => ({ renderFiles: doubles.renderFiles }));
vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../views/overview/panel', () => ({ refreshOverviewTab: doubles.refreshOverviewTab }));
vi.mock('../../views/project-flows/island', () => ({ projectFlows: () => ({ confirmStopWork: doubles.confirmStopWork, stopRunningWork: doubles.stopRunningWork }) }));
vi.mock('../../views/projects/helpers-island', () => ({ projectsUi: doubles.projectsUi }));
vi.mock('../../views/settings/SettingsPanel', () => ({ settingsMain: doubles.settingsMain }));
vi.mock('../../views/task-manager/island', () => ({ processViewerMain: doubles.processViewerMain }));

import * as controls from './sidebar-controls';
import { agentsQuery, setAgentQuery } from '../../views/agent-profiles/agents-view-state';
import { searchActionsView } from './search-actions-view';
import { app, ELEMENT_IDS, searchExcluded, sessionBusyState } from './state';
import type { AppProject, AppSession } from './state';
import * as overviewPanel from '../../views/overview/panel';
import * as plans from '../../views/plans/controller';
import * as routing from '../../views/project-page/routing';
import * as settings from '../../views/settings/SettingsPanel';
import * as sessionsModel from '../../views/sidebar/sessions/model';
import * as sessionsRender from '../../views/sidebar/sessions/render';
import * as taskManager from '../../views/task-manager/island';
import { setSidebarPage } from './seams';

setSidebarPage({ overviewPanel, plans, routing, settings, sessionsModel, sessionsRender, taskManager });

const api = { getSetting: vi.fn(), setSetting: vi.fn(), search: vi.fn() };

const named = (name: keyof typeof ELEMENT_IDS): HTMLElement => byId(ELEMENT_IDS[name]);
const inputNamed = (name: keyof typeof ELEMENT_IDS): HTMLInputElement => instance(named(name), HTMLInputElement);
const selectNamed = (name: keyof typeof ELEMENT_IDS): HTMLSelectElement => instance(named(name), HTMLSelectElement);
const inputOf = () => inputNamed('searchInput');

function tagOf(name: string): string {
  if (name === 'searchInput' || name === 'groupFoldersToggle') return 'input';
  return name.endsWith('Select') ? 'select' : 'div';
}

function buildPage(): void {
  for (const [name, id] of Object.entries(ELEMENT_IDS)) {
    const tag = tagOf(name);
    const node = document.createElement(tag);
    node.id = id;
    if (name === 'groupFoldersToggle') instance(node, HTMLInputElement).type = 'checkbox';
    if (tag === 'select') {
      for (const value of ['all', 'running', 'recent', 'pinned']) node.append(new Option(value, value));
    }
    document.body.append(node);
  }
  for (const id of ['search-stop-btn', 'search-restore-btn']) {
    const button = document.createElement('button');
    button.id = id;
    document.body.append(button);
  }
}

const session = (sessionId: string, extra: Record<string, unknown> = {}): AppSession => ({ sessionId, ...extra });
const project = (projectPath: string, sessions: AppSession[]): AppProject => ({ projectPath, sessions });

beforeEach(() => {
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.getSidebarSearchShown.mockReturnValue([]);
  doubles.projectsUi.mockReturnValue({});
  doubles.isSessionRunning.mockImplementation((id: string) => id.startsWith('run'));
  doubles.loadProjects.mockResolvedValue(undefined);
  setApi(api);
  buildPage();
  app.searchMatchIds = null;
  app.searchMatchProjectPaths = null;
  app.showArchived = false;
  app.cachedProjects = [];
  app.cachedAllProjects = [];
  app.activeTab = 'sessions';
  setListState({ view: 'sessions' });
  app.searchTitlesOnly = false;
  app.sessionListPrefs = { status: 'all', pinned: 'all', order: 'recent', groupByFolders: false };
  searchExcluded.query = null;
  searchExcluded.sessions.clear();
  searchExcluded.projects.clear();
  sessionBusyState.clear();
  searchActionsView.set({ barHidden: true, details: null });
});

afterEach(() => {
  vi.useRealTimers();
  controls.clearSearch();
  document.body.innerHTML = '';
  dropApi();
});

describe('refreshSidebar', () => {
  it('draws the projects of the archive choice, then the project pages, the bar and the overview', () => {
    const live = [project('/live', [])];
    const all = [project('/all', [])];
    app.cachedProjects = live;
    app.cachedAllProjects = all;
    controls.refreshSidebar();
    expect(doubles.renderProjects).toHaveBeenLastCalledWith(live, false);
    expect(doubles.refreshProjectViews).toHaveBeenLastCalledWith({ reason: 'project' });
    expect(doubles.refreshOverviewTab).toHaveBeenCalled();

    app.showArchived = true;
    controls.refreshSidebar({ resort: true, reason: 'sessions' });
    expect(doubles.renderProjects).toHaveBeenLastCalledWith(all, true);
    expect(doubles.refreshProjectViews).toHaveBeenLastCalledWith({ reason: 'sessions' });
  });

  it('draws only what a search found, among all the projects, less what was left out', () => {
    app.cachedAllProjects = [project('/a', [session('hit'), session('out'), session('miss')]), project('/b', [session('x')])];
    app.searchMatchIds = new Set(['hit', 'out']);
    searchExcluded.sessions.add('out');
    controls.refreshSidebar();
    const [drawn] = must(doubles.renderProjects.mock.lastCall);
    expect(drawn.map((p) => [p.projectPath, p.sessions.map((s) => s.sessionId)])).toEqual([['/a', ['hit']]]);
    expect(searchActionsView.get().barHidden).toBe(false);
  });
});

describe('what a search leaves out', () => {
  it('starts fresh for a new query and keeps what was left out for the same one', () => {
    searchExcluded.sessions.add('s');
    searchExcluded.projects.add('p');
    controls.resetSearchExclusions();
    expect(searchExcluded.sessions.has('s')).toBe(true);
    controls.resetSearchExclusions('abc');
    expect(searchExcluded.query).toBe('abc');
    expect(searchExcluded.sessions.size + searchExcluded.projects.size).toBe(0);
    searchExcluded.sessions.add('t');
    controls.resetSearchExclusions('abc');
    expect(searchExcluded.sessions.has('t')).toBe(true);
  });

  it('leaves a session and a project out of this search, then draws again', () => {
    controls.leaveOutOfSearch({ sessionId: 's1' });
    controls.leaveOutOfSearch({ projectId: 'p1' });
    controls.leaveOutOfSearch({});
    expect(searchExcluded.sessions).toEqual(new Set(['s1']));
    expect(searchExcluded.projects).toEqual(new Set(['p1']));
    expect(doubles.renderProjects).toHaveBeenCalledTimes(3);
  });
});

describe('the sessions a search shows', () => {
  it("are none without a search or in another tab, the project page's in Projects, the sidebar's in Sessions", () => {
    const a = session('a');
    expect(controls.searchShownSessions()).toEqual([]);
    app.searchMatchIds = new Set();
    app.activeTab = 'plans';
    expect(controls.searchShownSessions()).toEqual([]);
    app.activeTab = 'projects';
    setListState({ view: 'projects' });
    doubles.projectsUi.mockReturnValue({ searchShown: [a, a] });
    expect(controls.searchShownSessions()).toEqual([a]);
    doubles.projectsUi.mockReturnValue({});
    expect(controls.searchShownSessions()).toEqual([]);
    setListState({ view: 'sessions' });
    doubles.getSidebarSearchShown.mockReturnValue([a, session('b'), a]);
    expect(controls.searchShownSessions().map((s) => s.sessionId)).toEqual(['a', 'b']);
  });
});

describe('the bar under the search box', () => {
  it('hides when no search is on, keeping the last text', () => {
    searchActionsView.set({ barHidden: false, details: { count: '1 session', restoreHidden: true, restoreText: '', restoreTitle: '', stopDisabled: true, stopText: '', stopTitle: '' } });
    controls.updateSearchActions();
    expect(searchActionsView.get().barHidden).toBe(true);
    expect(searchActionsView.get().details?.count).toBe('1 session');
    app.searchMatchIds = new Set();
    app.activeTab = 'plans';
    controls.updateSearchActions();
    expect(searchActionsView.get().barHidden).toBe(true);
  });

  it('counts the sessions, the ones left out and the ones that run', () => {
    app.searchMatchIds = new Set();
    doubles.getSidebarSearchShown.mockReturnValue([session('run1'), session('idle')]);
    searchExcluded.projects.add('p');
    controls.updateSearchActions();
    expect(searchActionsView.get()).toEqual({
      barHidden: false,
      details: {
        count: '2 sessions',
        restoreHidden: false,
        restoreText: '1 left out',
        restoreTitle: 'Bring back what was left out of this search',
        stopDisabled: false,
        stopText: 'Stop 1 running',
        stopTitle: 'Stop the running sessions shown',
      },
    });
  });

  it('says none run, with one session or none', () => {
    app.searchMatchIds = new Set();
    doubles.getSidebarSearchShown.mockReturnValue([session('idle')]);
    controls.updateSearchActions();
    expect(searchActionsView.get().details).toMatchObject({ count: '1 session', restoreHidden: true, stopDisabled: true, stopText: 'None running', stopTitle: 'No session shown is running' });
  });
});

describe('stopSearchResults', () => {
  it('does nothing when no shown session runs', async () => {
    app.searchMatchIds = new Set();
    doubles.getSidebarSearchShown.mockReturnValue([session('idle')]);
    await controls.stopSearchResults();
    expect(doubles.confirmStopWork).not.toHaveBeenCalled();
  });

  it('asks once, with the busy ones named, and stops them', async () => {
    app.searchMatchIds = new Set();
    const busy = session('run-busy');
    const calm = session('run-calm');
    doubles.getSidebarSearchShown.mockReturnValue([busy, calm]);
    sessionBusyState.set('run-busy', true);
    sessionBusyState.set('run-calm', false);
    inputOf().value = '  needle ';
    doubles.confirmStopWork.mockResolvedValue(true);
    await controls.stopSearchResults();
    const expected = { sessions: [busy, calm], tasks: [], busy: [busy] };
    expect(doubles.confirmStopWork).toHaveBeenCalledWith(null, expected, { where: 'matching "needle"' });
    expect(doubles.stopRunningWork).toHaveBeenCalledWith(expected);
    expect(doubles.renderProjects).toHaveBeenCalled();
  });

  it('stops nothing when the user says no', async () => {
    app.searchMatchIds = new Set();
    doubles.getSidebarSearchShown.mockReturnValue([session('run1')]);
    doubles.confirmStopWork.mockResolvedValue(false);
    await controls.stopSearchResults();
    expect(doubles.stopRunningWork).not.toHaveBeenCalled();
    expect(doubles.renderProjects).not.toHaveBeenCalled();
  });
});

describe('the session list combos', () => {
  it('show the saved choices and light the combos that hide sessions', () => {
    app.sessionListPrefs = { status: 'running', pinned: 'all', order: 'pinned', groupByFolders: true };
    controls.syncSessionListControls();
    expect(selectNamed('sessionStatusSelect').value).toBe('running');
    expect(selectNamed('sessionOrderSelect').value).toBe('pinned');
    expect(inputNamed('groupFoldersToggle').checked).toBe(true);
    expect(named('sessionStatusSelect').classList.contains('is-on')).toBe(true);
    expect(named('sessionPinnedSelect').classList.contains('is-on')).toBe(false);
    app.sessionListPrefs = { status: 'all', pinned: 'pinned', order: 'recent', groupByFolders: false };
    controls.syncSessionListControls();
    expect(named('sessionStatusSelect').classList.contains('is-on')).toBe(false);
    expect(named('sessionPinnedSelect').classList.contains('is-on')).toBe(true);
  });

  it('keep a changed choice, sort again and draw', () => {
    controls.changeSessionListPref('status', 'running');
    expect(app.sessionListPrefs).toMatchObject({ status: 'running', order: 'recent' });
    expect(doubles.saveSessionListPrefs).toHaveBeenCalledWith(localStorage, app.sessionListPrefs);
    expect(doubles.renderProjects).toHaveBeenCalledWith([], true);
    expect(selectNamed('sessionStatusSelect').value).toBe('running');
  });
});

describe('lightWhileShown', () => {
  const flush = () => new Promise((resolve) => setTimeout(resolve, 0));

  it('does nothing without a tab or a page', () => {
    const tab = document.createElement('div');
    controls.lightWhileShown(null, tab);
    controls.lightWhileShown(tab, null);
    expect(tab.className).toBe('');
  });

  it('underlines the tab while its page is shown, and gives the underline back when it goes', async () => {
    const tab = document.createElement('div');
    const page = document.createElement('div');
    let own = true;
    controls.lightWhileShown(tab, page, () => own);
    expect(tab.classList.contains('open')).toBe(true);
    expect(tab.classList.contains('selected')).toBe(true);

    tab.classList.remove('selected');
    page.style.display = '';
    page.dataset.scope = 'x';
    await flush();
    expect(tab.classList.contains('selected')).toBe(false);

    own = false;
    tab.classList.add('selected');
    page.style.display = 'block';
    await flush();
    expect(tab.classList.contains('open')).toBe(false);
    expect(tab.classList.contains('selected')).toBe(false);

    page.style.display = 'none';
    own = true;
    await flush();
    expect(tab.classList.contains('open')).toBe(false);
  });

  it('lights a tab for a page that is shown, whatever owns it by default', () => {
    const tab = document.createElement('div');
    const page = document.createElement('div');
    controls.lightWhileShown(tab, page);
    expect(tab.classList.contains('open')).toBe(true);
  });
});

describe('clearSearch', () => {
  beforeEach(() => {
    inputOf().value = 'x';
    named('searchBar').classList.add('has-query');
    app.searchMatchIds = new Set(['a']);
    app.searchMatchProjectPaths = new Set(['/p']);
  });

  it('empties the box and draws all the sessions again in the Sessions and Projects tabs', () => {
    for (const tab of ['sessions', 'projects']) {
      app.activeTab = tab;
      app.searchMatchIds = new Set(['a']);
      controls.clearSearch();
      expect(app.searchMatchIds).toBeNull();
      expect(app.searchMatchProjectPaths).toBeNull();
    }
    expect(inputOf().value).toBe('');
    expect(named('searchBar').classList.contains('has-query')).toBe(false);
    expect(doubles.renderProjects).toHaveBeenCalledTimes(2);
  });

  it('takes the search of the agents away on the Agents tab', () => {
    setAgentQuery('rev');
    app.activeTab = 'agents';
    controls.clearSearch();
    expect(agentsQuery.get()).toBe('');
  });

  it('clears the match of the Plans tab and redraws the Files tab', () => {
    app.activeTab = 'plans';
    controls.clearSearch();
    expect(doubles.setPlansSearchMatch).toHaveBeenCalledWith(null);
    app.activeTab = 'memory';
    controls.clearSearch();
    expect(doubles.renderFiles).toHaveBeenCalledWith();
    app.activeTab = 'stats';
    controls.clearSearch();
    expect(doubles.renderFiles).toHaveBeenCalledTimes(1);
    expect(doubles.setPlansSearchMatch).toHaveBeenCalledTimes(1);
  });
});
