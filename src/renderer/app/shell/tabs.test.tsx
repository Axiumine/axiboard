// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The main area and the sidebar's tabs: what the main area shows, the Stats page, a click on a tab, the collapse button, the
// resize handle, the global shortcuts and the xterm warm-up. The views and the terminal are doubles; state and the page
// lookups are the real ones.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { terminalEntry as entryOf } from '../../../../testing/apptest-entry';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, callArg, callsOf, first, instance, must } from '../../../../testing/must';

const doubles = vi.hoisted(() => ({
  hideAllViewers: vi.fn(),
  loadPlans: vi.fn(),
  fitAndScroll: vi.fn(),
  safeFit: vi.fn(),
  showSession: vi.fn(),
  closeSessionOverview: vi.fn(),
  leaveProjectViews: vi.fn(),
  showProjectHome: vi.fn(),
  renderProjectList: vi.fn(),
  loadFiles: vi.fn(),
  restoreFilesEditor: vi.fn(),
  handleSessionNavKey: vi.fn(),
  initGridObservers: vi.fn(),
  isSessionNavKey: vi.fn(),
  isTextEditingTarget: vi.fn(),
  toggleGridView: vi.fn(),
  resetSearchExclusions: vi.fn(),
  updateSearchActions: vi.fn(),
  loadProjects: vi.fn(),
  isMac: vi.fn(),
  showOverviewTab: vi.fn(),
  loadStats: vi.fn(),
  registerKeys: vi.fn<typeof import('../keymap/keymap').registerKeys>(),
  terminalOpen: vi.fn(),
  terminalWrite: vi.fn(),
  terminalDispose: vi.fn(),
  terminalLoadAddon: vi.fn(),
  terminalOptions: vi.fn(),
}));

vi.mock('../../views/plans/controller', () => ({ hideAllViewers: doubles.hideAllViewers, loadPlans: doubles.loadPlans }));
vi.mock('../../terminal/terminal-manager', () => ({ fitAndScroll: doubles.fitAndScroll, safeFit: doubles.safeFit, showSession: doubles.showSession }));
vi.mock('../../views/overview/overview', () => ({ closeSessionOverview: doubles.closeSessionOverview }));
vi.mock('../../views/project-page/routing', () => ({ leaveProjectViews: doubles.leaveProjectViews, showProjectHome: doubles.showProjectHome }));
vi.mock('../../views/projects/list-render', () => ({ renderProjectList: doubles.renderProjectList }));
vi.mock('../../views/files/files-view', () => ({ loadFiles: doubles.loadFiles, restoreFilesEditor: doubles.restoreFilesEditor }));
vi.mock('../../views/grid/grid-view', () => ({
  handleSessionNavKey: doubles.handleSessionNavKey,
  initGridObservers: doubles.initGridObservers,
  isSessionNavKey: doubles.isSessionNavKey,
  isTextEditingTarget: doubles.isTextEditingTarget,
  toggleGridView: doubles.toggleGridView,
}));
vi.mock('./sidebar-controls', () => ({ resetSearchExclusions: doubles.resetSearchExclusions, updateSearchActions: doubles.updateSearchActions }));
vi.mock('./projects', () => ({ loadProjects: doubles.loadProjects }));
vi.mock('../../terminal/platform', () => ({ isMac: doubles.isMac, platformIsMac: doubles.isMac }));
vi.mock('../../views/overview/panel', () => ({ showOverviewTab: doubles.showOverviewTab }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('../../views/stats/island', () => ({ loadStats: doubles.loadStats }));
vi.mock('../keymap/keymap', () => ({ registerKeys: doubles.registerKeys }));
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    constructor(options: unknown) { doubles.terminalOptions(options); }
    loadAddon = doubles.terminalLoadAddon;
    open = doubles.terminalOpen;
    write = doubles.terminalWrite;
    dispose = doubles.terminalDispose;
  },
}));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: vi.fn() }));

import * as tabs from './tabs';
import { app, ELEMENT_IDS, LAST_TAB_KEY, openSessions, SIDEBAR_MIN_WIDTH } from './state';

const api = { getSetting: vi.fn(), setSetting: vi.fn() };

const named = (name: keyof typeof ELEMENT_IDS): HTMLElement => byId(ELEMENT_IDS[name]);
const tabButton = (tab: string): HTMLElement => first(document, `.sidebar-tab[data-tab="${tab}"]`);
const searchInput = (): HTMLInputElement => instance(named('searchInput'), HTMLInputElement);

function buildPage(): void {
  for (const [name, id] of Object.entries(ELEMENT_IDS)) {
    const node = document.createElement(name === 'searchInput' ? 'input' : 'div');
    node.id = id;
    document.body.append(node);
  }
  const strip = document.createElement('div');
  strip.id = 'sidebar-tabs';
  for (const tab of ['sessions', 'projects', 'plans', 'stats', 'memory', 'other', '']) {
    const button = document.createElement('button');
    button.className = 'sidebar-tab';
    if (tab) button.dataset.tab = tab;
    strip.append(button);
  }
  document.body.append(strip);
  for (const id of ['overview-panel', 'sidebar', 'sidebar-collapse-btn', 'sidebar-expand-btn', 'sidebar-resize-handle']) {
    const node = document.createElement('div');
    node.id = id;
    document.body.append(node);
  }
}

const terminalEntry = (closed = false) => entryOf({ closed });

beforeEach(() => {
  // The warm-up timer of every startTabs belongs to its test: a fake clock keeps it from firing in the next one.
  vi.useFakeTimers();
  for (const fn of Object.values(doubles)) fn.mockReset();
  for (const fn of Object.values(api)) fn.mockReset();
  doubles.loadProjects.mockResolvedValue(undefined);
  setApi(api);
  buildPage();
  app.activeTab = 'plans';
  app.activeSessionId = null;
  app.gridViewActive = false;
  app.projectsChangedWhileAway = false;
  app.searchMatchIds = new Set(['x']);
  app.searchMatchProjectPaths = new Set(['/p']);
  localStorage.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.restoreAllMocks();
  document.body.innerHTML = '';
  document.body.style.cursor = '';
  document.body.style.userSelect = '';
  openSessions.clear();
  dropApi();
});

describe('restoreTerminalArea', () => {
  it('shows the grid again and refits the terminals that are open', () => {
    app.gridViewActive = true;
    const open = terminalEntry();
    openSessions.set('a', open);
    openSessions.set('b', terminalEntry(true));
    tabs.restoreTerminalArea();
    expect(doubles.hideAllViewers).toHaveBeenCalled();
    expect(named('placeholder').style.display).toBe('none');
    expect(named('terminalHeader').style.display).toBe('none');
    expect(named('gridViewer').style.display).toBe('block');
    expect(callsOf(doubles.fitAndScroll)).toEqual([[open]]);
  });

  it('shows the active terminal when it is open, the placeholder otherwise', () => {
    app.activeSessionId = 'a';
    openSessions.set('a', terminalEntry());
    tabs.restoreTerminalArea();
    expect(doubles.showSession).toHaveBeenCalledWith('a');
    app.activeSessionId = 'gone';
    named('placeholder').style.display = 'none';
    tabs.restoreTerminalArea();
    expect(named('placeholder').style.display).toBe('');
    app.activeSessionId = null;
    named('placeholder').style.display = 'none';
    tabs.restoreTerminalArea();
    expect(named('placeholder').style.display).toBe('');
    expect(doubles.showSession).toHaveBeenCalledTimes(1);
  });
});

describe('the Stats page', () => {
  it('takes the main area and loads the numbers', () => {
    tabs.showStatsPage();
    expect(doubles.closeSessionOverview).toHaveBeenCalledWith('page');
    expect(named('statsViewer').style.display).toBe('flex');
    for (const hidden of ['placeholder', 'terminalArea', 'planViewer', 'memoryViewer', 'settingsViewer', 'processViewer'] as const) {
      expect(named(hidden).style.display).toBe('none');
    }
    expect(doubles.loadStats).toHaveBeenCalled();
    expect(Object.keys(tabs.globals)).toEqual(['restoreTerminalArea', 'showStatsPage']);
  });
});

describe('a click on a sidebar tab', () => {
  beforeEach(() => tabs.startTabs());

  it('does nothing for a button that is not a tab of the sidebar', () => {
    app.activeTab = 'plans';
    document.querySelectorAll<HTMLElement>('.sidebar-tab').forEach(button => { if (!button.dataset.tab) button.click(); });
    expect(app.activeTab).toBe('plans');
    expect(doubles.hideAllViewers).not.toHaveBeenCalled();
  });

  it('on the Sessions tab already shown: brings its page back, and takes the underline of another page', () => {
    app.activeTab = 'sessions';
    tabButton('other').classList.add('open', 'selected');
    tabButton('sessions').click();
    expect(doubles.showOverviewTab).toHaveBeenCalledTimes(1);
    expect(tabButton('other').classList.contains('selected')).toBe(false);
  });

  it('on the Projects or Stats tab already shown: brings its page back over a page that had the underline', () => {
    app.activeTab = 'projects';
    tabButton('projects').click();
    expect(doubles.showProjectHome).not.toHaveBeenCalled();
    tabButton('other').classList.add('open', 'selected');
    tabButton('projects').click();
    expect(doubles.showProjectHome).toHaveBeenCalledTimes(1);

    app.activeTab = 'stats';
    tabButton('other').classList.add('open', 'selected');
    tabButton('stats').click();
    expect(doubles.loadStats).toHaveBeenCalledTimes(1);
  });

  it('on the Plans tab already shown: leaves the main area as it is, with or without an underline', () => {
    app.activeTab = 'plans';
    tabButton('other').classList.add('open', 'selected');
    tabButton('plans').click();
    tabButton('plans').click();
    expect(doubles.loadPlans).not.toHaveBeenCalled();
    expect(doubles.showOverviewTab).not.toHaveBeenCalled();
    expect(doubles.showProjectHome).not.toHaveBeenCalled();
  });

  it('on another tab: clears the search, hides every sidebar area, and shows the new tab as active', () => {
    named('searchInput').setAttribute('value', 'x');
    searchInput().value = 'query';
    named('searchBar').classList.add('has-query', 'with-group');
    byId('overview-panel').removeAttribute('hidden');
    tabButton('other').click();
    expect(app.activeTab).toBe('other');
    expect(searchInput().value).toBe('');
    expect(named('searchBar').classList.contains('has-query')).toBe(false);
    expect(named('searchBar').classList.contains('with-group')).toBe(false);
    expect(named('searchBar').style.display).toBe('none');
    expect(app.searchMatchIds).toBeNull();
    expect(app.searchMatchProjectPaths).toBeNull();
    expect(doubles.resetSearchExclusions).toHaveBeenCalled();
    expect(doubles.updateSearchActions).toHaveBeenCalled();
    for (const hidden of ['sidebarContent', 'projectsContent', 'plansContent', 'statsContent', 'memoryContent', 'filesFilters', 'plansFilters', 'sessionFilters'] as const) {
      expect(named(hidden).style.display).toBe('none');
    }
    expect(byId('overview-panel').hasAttribute('hidden')).toBe(true);
    expect(named('donateBar').hidden).toBe(true);
    expect(tabButton('other').classList.contains('active')).toBe(true);
    expect(tabButton('plans').classList.contains('active')).toBe(false);
    expect(doubles.leaveProjectViews).not.toHaveBeenCalled();
    expect(localStorage.getItem(LAST_TAB_KEY)).toBeNull();
  });

  it('copes with a page that has no filters, no overview panel and no donation box', () => {
    for (const name of ['filesFilters', 'plansFilters', 'donateBar'] as const) named(name).remove();
    byId('overview-panel').remove();
    tabButton('plans').click();
    app.activeTab = 'stats';
    tabButton('plans').click();
    expect(app.activeTab).toBe('plans');
    expect(doubles.loadPlans).toHaveBeenCalled();
    tabButton('memory').click();
    expect(app.activeTab).toBe('memory');
    expect(doubles.loadFiles).toHaveBeenCalled();
  });

  it('to Sessions: leaves the project views, shows the overview and remembers the tab, loading what changed while away', () => {
    app.activeTab = 'projects';
    app.projectsChangedWhileAway = true;
    tabButton('sessions').click();
    expect(doubles.leaveProjectViews).toHaveBeenCalledTimes(1);
    expect(doubles.showOverviewTab).toHaveBeenCalledTimes(1);
    expect(localStorage.getItem(LAST_TAB_KEY)).toBe('sessions');
    expect(app.projectsChangedWhileAway).toBe(false);
    expect(doubles.loadProjects).toHaveBeenCalledTimes(1);
    expect(named('donateBar').hidden).toBe(true);

    app.activeTab = 'plans';
    tabButton('sessions').click();
    expect(doubles.loadProjects).toHaveBeenCalledTimes(1);
  });

  it('to Projects: shows the list and the search with its group combo; reloads first when things changed while away', async () => {
    app.activeTab = 'sessions';
    tabButton('projects').click();
    expect(doubles.leaveProjectViews).toHaveBeenCalledTimes(1);
    expect(named('searchBar').style.display).toBe('');
    expect(named('searchBar').classList.contains('with-group')).toBe(true);
    expect(searchInput().placeholder).toBe('Search projects and sessions...');
    expect(named('projectsContent').style.display).toBe('');
    expect(doubles.renderProjectList).toHaveBeenCalledTimes(1);
    expect(doubles.showProjectHome).toHaveBeenCalledTimes(1);
    expect(named('donateBar').hidden).toBe(false);
    expect(localStorage.getItem(LAST_TAB_KEY)).toBe('projects');

    app.activeTab = 'plans';
    app.projectsChangedWhileAway = true;
    tabButton('projects').click();
    await Promise.resolve();
    await Promise.resolve();
    expect(doubles.loadProjects).toHaveBeenCalledTimes(1);
    expect(doubles.renderProjectList).toHaveBeenCalledTimes(1);
    expect(doubles.showProjectHome).toHaveBeenCalledTimes(2);
    expect(app.projectsChangedWhileAway).toBe(false);
  });

  it('to Plans: shows the search, the filters and the plans', () => {
    tabButton('stats').click();
    app.activeTab = 'stats';
    tabButton('plans').click();
    expect(searchInput().placeholder).toBe('Search plans...');
    expect(named('plansFilters').style.display).toBe('');
    expect(named('plansContent').style.display).toBe('');
    expect(doubles.loadPlans).toHaveBeenCalledTimes(1);
  });

  it('to Stats: shows the numbers in the main area', () => {
    tabButton('stats').click();
    expect(named('statsContent').style.display).toBe('');
    expect(named('statsViewer').style.display).toBe('flex');
    expect(doubles.loadStats).toHaveBeenCalledTimes(1);
  });

  it('to Files: shows the search, the filters and the editor', () => {
    tabButton('memory').click();
    expect(searchInput().placeholder).toBe('Search files...');
    expect(named('filesFilters').style.display).toBe('');
    expect(named('memoryContent').style.display).toBe('');
    expect(doubles.loadFiles).toHaveBeenCalled();
    expect(doubles.restoreFilesEditor).toHaveBeenCalled();
  });

  it('goes on when the browser will not store the tab', () => {
    vi.spyOn(Storage.prototype, 'setItem').mockImplementation(() => { throw new Error('quota'); });
    app.activeTab = 'plans';
    tabButton('sessions').click();
    expect(app.activeTab).toBe('sessions');
  });
});

describe('the sidebar', () => {
  beforeEach(() => tabs.startTabs());

  it('starts the grid observers, collapses and expands', () => {
    expect(doubles.initGridObservers).toHaveBeenCalledTimes(1);
    byId('sidebar-collapse-btn').click();
    expect(byId('sidebar').classList.contains('collapsed')).toBe(true);
    byId('sidebar-expand-btn').click();
    expect(byId('sidebar').classList.contains('collapsed')).toBe(false);
  });

  const drag = (x: number) => window.dispatchEvent(new MouseEvent('mousemove', { clientX: x }));
  const drop = () => window.dispatchEvent(new MouseEvent('mouseup'));

  it('resizes by dragging the handle, between the narrowest the tab strip allows and 600', () => {
    drag(500);
    expect(byId('sidebar').style.width).toBe('');
    const down = new MouseEvent('mousedown', { cancelable: true });
    byId('sidebar-resize-handle').dispatchEvent(down);
    expect(down.defaultPrevented).toBe(true);
    expect(byId('sidebar-resize-handle').classList.contains('dragging')).toBe(true);
    expect(document.body.style.cursor).toBe('col-resize');
    expect(document.body.style.userSelect).toBe('none');
    drag(450);
    expect(byId('sidebar').style.width).toBe('450px');
    drag(10);
    expect(byId('sidebar').style.width).toBe(`${SIDEBAR_MIN_WIDTH}px`);
    drag(900);
    expect(byId('sidebar').style.width).toBe('600px');
    api.getSetting.mockResolvedValue(null);
    drop();
    expect(byId('sidebar-resize-handle').classList.contains('dragging')).toBe(false);
    expect(document.body.style.cursor).toBe('');
    expect(document.body.style.userSelect).toBe('');
  });

  it('saves the width in the global settings, next to what they hold, and refits the active terminal', async () => {
    app.activeSessionId = 'a';
    const entry = terminalEntry();
    openSessions.set('a', entry);
    api.getSetting.mockResolvedValue({ theme: 'dark' });
    byId('sidebar-resize-handle').dispatchEvent(new MouseEvent('mousedown'));
    drag(420);
    drop();
    expect(doubles.safeFit).toHaveBeenCalledWith(entry);
    await vi.waitFor(() => expect(api.setSetting).toHaveBeenCalledWith('global', { theme: 'dark', sidebarWidth: 420 }));
    expect(api.getSetting).toHaveBeenCalledWith('global');
  });

  it('saves the width even when there are no settings yet, and refits nothing in the grid or for a closed session', async () => {
    app.gridViewActive = true;
    app.activeSessionId = 'a';
    openSessions.set('a', terminalEntry());
    api.getSetting.mockResolvedValue(null);
    byId('sidebar-resize-handle').dispatchEvent(new MouseEvent('mousedown'));
    drag(430);
    drop();
    drop();
    await vi.waitFor(() => expect(api.setSetting).toHaveBeenCalledWith('global', { sidebarWidth: 430 }));
    expect(doubles.safeFit).not.toHaveBeenCalled();

    app.gridViewActive = false;
    app.activeSessionId = 'gone';
    byId('sidebar-resize-handle').dispatchEvent(new MouseEvent('mousedown'));
    drop();
    expect(doubles.safeFit).not.toHaveBeenCalled();
  });

  it('leaves a stored setting that is no object as it is', async () => {
    api.getSetting.mockResolvedValue('garbled');
    byId('sidebar-resize-handle').dispatchEvent(new MouseEvent('mousedown'));
    drag(420);
    drop();
    await Promise.resolve();
    expect(api.setSetting).not.toHaveBeenCalled();
  });

  it('saves nothing when the sidebar has no width of its own yet', () => {
    byId('sidebar-resize-handle').dispatchEvent(new MouseEvent('mousedown'));
    byId('sidebar').style.width = '';
    drop();
    expect(api.getSetting).not.toHaveBeenCalled();
  });
});

describe('the global shortcuts', () => {
  function shortcut(): (event: KeyboardEvent) => void {
    tabs.startTabs();
    const registered = must(doubles.registerKeys.mock.lastCall?.[0]);
    expect(registered).toMatchObject({ id: 'session-shortcuts', target: 'document', phase: 'bubble', windows: 'both' });
    return registered.handler;
  }

  const key = (init: KeyboardEventInit & { handled?: boolean }, target: EventTarget | null = document.body): KeyboardEvent => {
    const event = new KeyboardEvent('keydown', { cancelable: true, ...init });
    Object.defineProperty(event, 'target', { value: target });
    if (init.handled) (event as KeyboardEvent & { _handled?: boolean })._handled = true;
    return event;
  };

  it('ignores a key a terminal already handled', () => {
    shortcut()(key({ key: 'g', ctrlKey: true, shiftKey: true, handled: true }));
    expect(doubles.toggleGridView).not.toHaveBeenCalled();
    expect(doubles.handleSessionNavKey).not.toHaveBeenCalled();
  });

  it('toggles the Session Overview on Ctrl+Shift+G, Cmd+Shift+G on a Mac', () => {
    doubles.isMac.mockReturnValue(false);
    const handler = shortcut();
    const event = key({ key: 'g', ctrlKey: true, shiftKey: true });
    handler(event);
    expect(event.defaultPrevented).toBe(true);
    expect(doubles.toggleGridView).toHaveBeenCalledTimes(1);

    handler(key({ key: 'g', metaKey: true, shiftKey: true }));
    expect(doubles.toggleGridView).toHaveBeenCalledTimes(1);
    doubles.isMac.mockReturnValue(true);
    handler(key({ key: 'g', metaKey: true, shiftKey: true }));
    expect(doubles.toggleGridView).toHaveBeenCalledTimes(2);
    handler(key({ key: 'g', metaKey: true, shiftKey: true, altKey: true }));
    expect(doubles.toggleGridView).toHaveBeenCalledTimes(2);
  });

  it('leaves the arrows to a text field, and gives every other key to the session navigation', () => {
    doubles.isMac.mockReturnValue(false);
    doubles.isTextEditingTarget.mockReturnValue(true);
    doubles.isSessionNavKey.mockReturnValue(true);
    const handler = shortcut();
    const typed = key({ key: 'ArrowDown', ctrlKey: true });
    handler(typed);
    expect(doubles.handleSessionNavKey).not.toHaveBeenCalled();

    // Previous session (Ctrl+Shift+[ here) is not a cursor move: a text field does not keep it.
    const previous = key({ key: '[', code: 'BracketLeft', ctrlKey: true, shiftKey: true });
    handler(previous);
    expect(doubles.handleSessionNavKey).toHaveBeenCalledWith(previous);

    doubles.isTextEditingTarget.mockReturnValue(false);
    handler(typed);
    expect(doubles.handleSessionNavKey).toHaveBeenCalledWith(typed);

    doubles.isTextEditingTarget.mockReturnValue(true);
    doubles.isSessionNavKey.mockReturnValue(false);
    handler(typed);
    expect(doubles.handleSessionNavKey).toHaveBeenCalledTimes(3);
  });
});

describe('the xterm warm-up', () => {
  it('opens a hidden terminal off screen after 100 ms, then removes it on the next frame', async () => {
    tabs.startTabs();
    expect(doubles.terminalOpen).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(100);
    expect(doubles.terminalOptions).toHaveBeenCalledWith({ cols: 80, rows: 10 });
    expect(doubles.terminalLoadAddon).toHaveBeenCalledTimes(1);
    const host = instance(callArg(doubles.terminalOpen, 0, 0), HTMLElement);
    expect(host.style.left).toBe('-9999px');
    expect(host.isConnected).toBe(true);
    expect(doubles.terminalWrite).toHaveBeenCalledWith(' ');
    expect(doubles.terminalDispose).not.toHaveBeenCalled();
    await vi.advanceTimersByTimeAsync(20);
    expect(doubles.terminalDispose).toHaveBeenCalledTimes(1);
    expect(host.isConnected).toBe(false);
  });
});
