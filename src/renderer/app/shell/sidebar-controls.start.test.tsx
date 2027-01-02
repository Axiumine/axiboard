// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The sidebar's controls, started: the listeners of the buttons, the tab lights, the title-only toggle and the debounced
// search box. The views it draws through are doubles; state, search-results, the search bar's state and the page lookups
// are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, instance } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  renderProjects: vi.fn(),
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
import { agentsQuery } from '../../views/agent-profiles/agents-view-state';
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

describe('startSidebarControls', () => {
  beforeEach(() => {
    api.getSetting.mockResolvedValue(false);
    api.setSetting.mockResolvedValue(undefined);
  });

  it('wires the search bar buttons: stop the results, bring back what was left out', async () => {
    controls.startSidebarControls();
    searchExcluded.sessions.add('s');
    searchExcluded.projects.add('p');
    byId('search-restore-btn').click();
    expect(searchExcluded.sessions.size + searchExcluded.projects.size).toBe(0);
    expect(doubles.renderProjects).toHaveBeenCalled();
    byId('search-stop-btn').click();
    await Promise.resolve();
    expect(doubles.confirmStopWork).not.toHaveBeenCalled();
  });

  it('toggles the archive, draws icons on the buttons and keeps the combos in step', () => {
    controls.startSidebarControls();
    expect(named('archiveToggle').querySelector('svg')).not.toBeNull();
    expect(named('globalSettingsBtn').querySelector('svg')).not.toBeNull();
    expect(named('taskManagerTab').querySelector('svg')).not.toBeNull();
    named('archiveToggle').click();
    expect(app.showArchived).toBe(true);
    expect(named('archiveToggle').classList.contains('active')).toBe(true);
    named('archiveToggle').click();
    expect(app.showArchived).toBe(false);

    const status = selectNamed('sessionStatusSelect');
    status.value = 'running';
    status.dispatchEvent(new Event('change'));
    selectNamed('sessionPinnedSelect').value = 'pinned';
    named('sessionPinnedSelect').dispatchEvent(new Event('change'));
    selectNamed('sessionOrderSelect').value = 'pinned';
    named('sessionOrderSelect').dispatchEvent(new Event('change'));
    const group = inputNamed('groupFoldersToggle');
    group.checked = true;
    group.dispatchEvent(new Event('change'));
    expect(app.sessionListPrefs).toEqual({ status: 'running', pinned: 'pinned', order: 'pinned', groupByFolders: true });
  });

  it('loads the projects again, sorted, from the re-sort button', () => {
    controls.startSidebarControls();
    named('resortBtn').click();
    expect(doubles.loadProjects).toHaveBeenCalledWith({ resort: true });
  });

  it('opens the global settings, and the Task Manager', () => {
    controls.startSidebarControls();
    const openSettingsViewer = vi.fn();
    doubles.settingsMain.mockReturnValue({ openSettingsViewer });
    named('globalSettingsBtn').click();
    expect(openSettingsViewer).toHaveBeenCalledWith('global');
    const open = vi.fn();
    doubles.processViewerMain.mockReturnValue({ open });
    named('taskManagerTab').click();
    expect(open).toHaveBeenCalled();
  });

  it('reports a missing settings page or Task Manager page by throwing in the click', () => {
    const errors: unknown[] = [];
    const onError = (event: ErrorEvent): void => {
      errors.push(Reflect.get(event, 'error'));
      event.preventDefault();
    };
    window.addEventListener('error', onError);
    controls.startSidebarControls();
    named('globalSettingsBtn').click();
    named('taskManagerTab').click();
    window.removeEventListener('error', onError);
    expect(errors.map((error) => (error instanceof Error ? error.message : error))).toEqual(['openSettingsViewer is not a function', 'openProcessViewer is not a function']);
  });

  it('lights the two tabs while their pages are on screen, and re-selects an open tab when it is clicked again', () => {
    named('processViewer').style.display = '';
    named('settingsViewer').style.display = '';
    named('settingsViewer').dataset.scope = 'project';
    doubles.processViewerMain.mockReturnValue({ open: vi.fn() });
    doubles.settingsMain.mockReturnValue({ openSettingsViewer: vi.fn() });
    controls.startSidebarControls();
    expect(named('taskManagerTab').classList.contains('open')).toBe(true);
    expect(named('globalSettingsBtn').classList.contains('open')).toBe(false);
    named('taskManagerTab').classList.remove('selected');
    named('taskManagerTab').click();
    expect(named('taskManagerTab').classList.contains('selected')).toBe(true);
    named('globalSettingsBtn').click();
    expect(named('globalSettingsBtn').classList.contains('selected')).toBe(false);
  });

  it('starts with the saved title-only search, and toggles it with a re-run of the query', async () => {
    api.getSetting.mockResolvedValue(true);
    controls.startSidebarControls();
    await vi.waitFor(() => expect(app.searchTitlesOnly).toBe(true));
    expect(named('searchTitlesToggle').classList.contains('active')).toBe(true);

    const inputs: number[] = [];
    inputOf().addEventListener('input', () => inputs.push(1));
    named('searchTitlesToggle').click();
    await vi.waitFor(() => expect(api.setSetting).toHaveBeenCalledWith('searchTitlesOnly', false));
    expect(named('searchTitlesToggle').classList.contains('active')).toBe(false);
    expect(inputs).toEqual([]);

    inputOf().value = 'abc';
    named('searchTitlesToggle').click();
    await vi.waitFor(() => expect(inputs).toEqual([1]));
    expect(app.searchTitlesOnly).toBe(true);
  });

  it('clears the search from its X and puts the focus back in the box', () => {
    controls.startSidebarControls();
    inputOf().value = 'abc';
    named('searchClear').click();
    expect(inputOf().value).toBe('');
    expect(document.activeElement).toBe(inputOf());
  });
});

describe('the search box', () => {
  async function typeQuery(query: string): Promise<void> {
    inputOf().value = query;
    inputOf().dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(200);
  }

  beforeEach(() => {
    vi.useFakeTimers();
    api.getSetting.mockResolvedValue(false);
    controls.startSidebarControls();
  });

  it('on the Agents tab searches the list of the agents as it is typed, with nothing asked of main', async () => {
    controls.startSidebarControls();
    app.activeTab = 'agents';
    await typeQuery('rev');
    await vi.waitFor(() => expect(agentsQuery.get()).toBe('rev'));
    expect(api.search).not.toHaveBeenCalled();
    agentsQuery.set('');
  });

  it('shows the clear button while there is a query, and waits for the typing to stop', async () => {
    api.search.mockResolvedValue([]);
    inputOf().value = 'ab';
    inputOf().dispatchEvent(new Event('input'));
    expect(named('searchBar').classList.contains('has-query')).toBe(true);
    await vi.advanceTimersByTimeAsync(150);
    inputOf().dispatchEvent(new Event('input'));
    await vi.advanceTimersByTimeAsync(150);
    expect(api.search).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(50);
    expect(api.search).toHaveBeenCalledTimes(1);
    inputOf().value = '';
    inputOf().dispatchEvent(new Event('input'));
    expect(named('searchBar').classList.contains('has-query')).toBe(false);
  });

  it('searches the sessions, with the titles of the rows that have no transcript, and starts fresh for the query', async () => {
    app.cachedAllProjects = [project('/a', [session('titled', { summary: 'needle in title' })])];
    api.search.mockResolvedValue([{ id: 'indexed' }]);
    await typeQuery('needle');
    expect(api.search).toHaveBeenCalledWith('session', 'needle', false);
    expect(app.searchMatchIds).toEqual(new Set(['indexed', 'titled']));
    expect(searchExcluded.query).toBe('needle');
    expect(app.searchMatchProjectPaths).toBeNull();
    expect(doubles.renderProjects).toHaveBeenCalled();
  });

  it('leaves the lists as they were when another search has followed', async () => {
    const answers: ((found: { id: string }[]) => void)[] = [];
    api.search.mockImplementation(() => new Promise((resolve) => answers.push(resolve)));
    await typeQuery('first');
    await typeQuery('second');
    answers[1]?.([{ id: 'two' }]);
    await vi.advanceTimersByTimeAsync(0);
    answers[0]?.([{ id: 'one' }]);
    await vi.advanceTimersByTimeAsync(0);
    expect(app.searchMatchIds).toEqual(new Set(['two']));
    expect(searchExcluded.query).toBe('second');
  });

  it('also matches the project names, in title-only mode, each once', async () => {
    app.searchTitlesOnly = true;
    app.activeTab = 'projects';
    app.cachedAllProjects = [project('/work/alpha-site', []), project('/work/beta', []), project('/work/alpha-two', [])];
    api.search.mockResolvedValue([]);
    await typeQuery('ALPHA');
    expect(api.search).toHaveBeenCalledWith('session', 'ALPHA', true);
    expect(app.searchMatchProjectPaths).toEqual(new Set(['/work/alpha-site', '/work/alpha-two']));
  });

  it('keeps no project path when no project name matches in title-only mode', async () => {
    app.searchTitlesOnly = true;
    app.cachedAllProjects = [project('/work/beta', [])];
    api.search.mockResolvedValue([]);
    await typeQuery('zzz');
    expect(app.searchMatchProjectPaths).toBeNull();
  });

  it('searches the plans, and the Files tab in the agent files and the opened ones', async () => {
    app.activeTab = 'plans';
    api.search.mockResolvedValue([{ id: 'p1' }]);
    await typeQuery('plan q');
    expect(api.search).toHaveBeenCalledWith('plan', 'plan q', false);
    expect(doubles.setPlansSearchMatch).toHaveBeenCalledWith(new Set(['p1']));

    app.activeTab = 'memory';
    api.search.mockImplementation((kind: string) => Promise.resolve([{ id: `${kind}-hit` }]));
    await typeQuery('file q');
    expect(doubles.renderFiles).toHaveBeenCalledWith(new Set(['memory-hit', 'opened-hit']));
  });

  it('does not search in another tab', async () => {
    app.activeTab = 'stats';
    await typeQuery('anything');
    expect(api.search).not.toHaveBeenCalled();
  });

  it('clears the search when the query is blank', async () => {
    app.searchMatchIds = new Set(['a']);
    await typeQuery('   ');
    expect(api.search).not.toHaveBeenCalled();
    expect(app.searchMatchIds).toBeNull();
    expect(inputOf().value).toBe('');
  });

  it('forgets the results of the search when it fails in the sessions tabs, and only there', async () => {
    api.search.mockRejectedValue(new Error('index down'));
    app.searchMatchIds = new Set(['a']);
    app.searchMatchProjectPaths = new Set(['/p']);
    await typeQuery('boom');
    expect(app.searchMatchIds).toBeNull();
    expect(app.searchMatchProjectPaths).toBeNull();
    expect(doubles.renderProjects).toHaveBeenCalled();

    doubles.renderProjects.mockClear();
    app.activeTab = 'plans';
    await typeQuery('boom again');
    expect(doubles.renderProjects).not.toHaveBeenCalled();
  });
});
