// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview panel (panel.ts), second part: a search that changes or ends, ids that change under it, what it
// leaves out, "Stop N running", the places and CLIs the filters offer, the + New session menu and its popover, and the
// page's start. The modules it imports are stand-ins (testing/overview-panel-world.ts).
// Run: npx vitest run src/renderer/views/overview/panel.coverage-b.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { menuRows, ovPanelOf } from '../../../../testing/overview-stand-ins';
import { fieldsOf } from '../../../common/unknown-values';
import { showContextMenu } from '../../ui/context-menu';
import type { MenuItem } from '../../ui/menu-model';
import { partly } from '../../../../testing/stand-in';
import { fns, resetWorld, world } from '../../../../testing/overview-panel-world';
import type { WorldSession } from '../../../../testing/overview-panel-world';
import { setHtml } from '../../../../testing/test-dom';

vi.mock('./overview', async () => (await import('../../../../testing/overview-panel-world')).overviewMock());
vi.mock('../../app/shell/state', async () => (await import('../../../../testing/overview-panel-world')).stateMock());
vi.mock('../../app/shell/activity', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.activity());
vi.mock('../../app/shell/sidebar-controls', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.sidebarControls());
vi.mock('../../app/shell/terminal-area', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.tabs());
vi.mock('../../app/shell/tabs', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.tabs());
vi.mock('../../ui/context-menu', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.contextMenu());
vi.mock('../../ui/icons', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.icons());
vi.mock('../dialogs/dialogs', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.dialogs());
vi.mock('../dialogs/new-session-popover', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.newSessionPopover());
vi.mock('../project-flows/island', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.flows());
vi.mock('../projects/menus-items', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.menusItems());
vi.mock('../projects/list-rows', async () => (await import('../../../../testing/overview-panel-world')).otherMocks.listRows());

import { getOverviewSearch, installOverviewPanel, keepInOverviewSearch, overviewFolderFor, overviewLeaveOutItems, overviewLeftOut, overviewPanel, overviewPanelPage, overviewSearchKept, setOverviewSearch, showOverviewNewSession, showOverviewNewSessionPopover, showOverviewPanelIn } from './panel';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const own = overviewPanelPage.functions;
const state = ovPanelOf(overviewPanelPage.globals());
const session = (id: string, extra: Partial<WorldSession> = {}): WorldSession => ({ sessionId: id, projectPath: `/work/${id}`, ...extra });
const panelEl = (): HTMLElement => must(document.getElementById('overview-panel'));
const lastMenu = (): MenuItem[] => menuRows(must(vi.mocked(showContextMenu).mock.calls.at(-1))[0]);

beforeEach(() => {
  resetWorld();
  setHtml(document.body, '<div id="main"></div><div id="overview-panel" hidden></div>');
  Object.assign(state, { el: null, timer: 0, seq: 0, clis: null, listsKey: '', frame: 0, sliders: {}, popover: null });
  setOverviewSearch(null);
  overviewLeftOut.clear();
  overviewSearchKept.clear();
});

afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
  Reflect.deleteProperty(window, 'api');
});

describe('a search that changes', () => {
  const search = (query: string, ...ids: string[]) => ({ query, ids: new Set(ids) });

  test('a new query starts with nothing left out or kept and draws the page anew from its first page', () => {
    setOverviewSearch(search('a', 'x'));
    overviewLeftOut.add('x');
    overviewSearchKept.add('y');
    world.ovState.page = 3;
    own.setOverviewSearch(search('b', 'z'));
    expect(getOverviewSearch()?.query).toBe('b');
    expect([...overviewLeftOut, ...overviewSearchKept]).toEqual([]);
    expect(world.ovState.page).toBe(0);
    expect(fns.refreshSessionOverview).toHaveBeenLastCalledWith({ resort: true });
  });

  test('the same query keeps what was left out and the sessions kept in, and stays on its page', () => {
    setOverviewSearch(search('a', 'x'));
    overviewLeftOut.add('x');
    overviewSearchKept.add('k');
    world.ovState.page = 2;
    own.setOverviewSearch(search('a', 'z'));
    expect(getOverviewSearch()?.ids).toEqual(new Set(['z', 'k']));
    expect(overviewLeftOut.has('x')).toBe(true);
    expect(world.ovState.page).toBe(2);
    expect(fns.refreshSessionOverview).toHaveBeenLastCalledWith({ resort: false });
  });

  test('ending a search clears what it left out', () => {
    setOverviewSearch(search('a'));
    overviewLeftOut.add('x');
    own.setOverviewSearch(null);
    expect(getOverviewSearch()).toBeNull();
    expect(overviewLeftOut.size).toBe(0);
    own.setOverviewSearch(null);
    expect(fns.refreshSessionOverview).toHaveBeenLastCalledWith({ resort: false });
  });

  test('a session started during a search joins its results, and stays when the query runs again', () => {
    keepInOverviewSearch('n1');
    expect(overviewSearchKept.size).toBe(0);
    setOverviewSearch(search('a'));
    keepInOverviewSearch('');
    keepInOverviewSearch('n1');
    expect(getOverviewSearch()?.ids.has('n1')).toBe(true);
    expect(overviewSearchKept.has('n1')).toBe(true);
  });

  test('a session that changes id is still a result, still kept and still left out under the new id', () => {
    setOverviewSearch(search('a', 'old'));
    overviewSearchKept.add('old');
    overviewLeftOut.add('old');
    own.followOverviewSearchRekey('', 'new');
    own.followOverviewSearchRekey('old', '');
    own.followOverviewSearchRekey('same', 'same');
    expect(getOverviewSearch()?.ids).toEqual(new Set(['old']));
    own.followOverviewSearchRekey('old', 'new');
    expect(getOverviewSearch()?.ids).toEqual(new Set(['old', 'new']));
    expect([...overviewSearchKept]).toEqual(['old', 'new']);
    expect([...overviewLeftOut]).toEqual(['old', 'new']);
    own.followOverviewSearchRekey('unknown', 'other');
    expect(overviewLeftOut.has('other')).toBe(false);
    setOverviewSearch(null);
    expect(() => own.followOverviewSearchRekey('old', 'again')).not.toThrow();
  });

  test('running it again reads the field of the panel, and does nothing without one', async () => {
    expect(own.rerunOverviewSearch()).toBeUndefined();
    state.el = document.createElement('div');
    expect(own.rerunOverviewSearch()).toBeUndefined();
    state.el.innerHTML = '<input class="ovp-search-input">';
    must(state.el.querySelector<HTMLInputElement>('.ovp-search-input')).value = 'alpha';
    world.sessions = [session('a', { name: 'alpha' })];
    state.timer = setTimeout(() => undefined, 10_000);
    await own.rerunOverviewSearch();
    expect(getOverviewSearch()?.query).toBe('alpha');
  });

  test("the results bar counts the page's total and each running card once, and nothing without a render", () => {
    expect(own.overviewSearchSummary(null)).toBeNull();
    expect(own.overviewSearchSummary({ total: 4, runningIds: ['a', 'a', 'b'] })).toEqual({ count: 4, running: 2 });
  });
});

describe('what a search leaves out', () => {
  test("a card's menu offers it only during a search and for sessions that exist", () => {
    expect(overviewLeaveOutItems(['a'])).toEqual([]);
    setOverviewSearch({ query: 'q', ids: new Set() });
    expect(overviewLeaveOutItems(undefined)).toEqual([]);
    expect(overviewLeaveOutItems([null, undefined, ''])).toEqual([]);
    const items = overviewLeaveOutItems(['a', null, 'b']);
    expect(items.map((i) => i.label ?? 'sep')).toEqual(['sep', 'Leave out of this search']);
    items.at(1)?.onClick?.();
    expect([...overviewLeftOut]).toEqual(['a', 'b']);
    expect(fns.refreshSessionOverview).toHaveBeenCalledTimes(1);
  });
});

describe('Stop N running', () => {
  const running = (...ids: string[]) => {
    world.results = { total: ids.length, runningIds: ids };
  };

  test('does nothing without a search, a render, or any session to stop', async () => {
    running('a');
    await own.stopOverviewResults();
    setOverviewSearch({ query: 'q', ids: new Set() });
    world.results = null;
    await own.stopOverviewResults();
    running('ghost');
    await own.stopOverviewResults();
    expect(fns.confirmStopWork).not.toHaveBeenCalled();
  });

  test('asks once for the running sessions it knows, the busy ones marked, and stops them when confirmed', async () => {
    setOverviewSearch({ query: 'parser', ids: new Set() });
    world.sessionById.set('a', session('a'));
    world.open.set('b', { session: session('b') });
    world.open.set('c', undefined);
    world.busy.set('a', true);
    world.busy.set('b', false);
    running('a', 'b', 'a', 'c');
    await own.stopOverviewResults();
    const [project, work, options] = must(fns.confirmStopWork.mock.calls.at(0));
    expect(project).toBeNull();
    expect(work).toEqual({ sessions: [session('a'), session('b')], tasks: [], busy: [session('a')] });
    expect(options).toEqual({ where: 'matching "parser"' });
    expect(fns.stopRunningWork).toHaveBeenCalledWith(work);
    expect(fns.refreshSidebar).toHaveBeenCalledTimes(1);
  });

  test('a refused confirmation stops nothing', async () => {
    setOverviewSearch({ query: 'q', ids: new Set() });
    world.sessionById.set('a', session('a'));
    running('a');
    fns.confirmStopWork.mockResolvedValue(false);
    await own.stopOverviewResults();
    expect(fns.stopRunningWork).not.toHaveBeenCalled();
    expect(fns.refreshSidebar).not.toHaveBeenCalled();
  });
});

describe('the choices the controls offer', () => {
  test('the CLIs are those switched on, Terminal, and any already chosen; all of them until main says', () => {
    expect(own.overviewCliChoices(null, [])).toEqual(['claude', 'codex', 'opencode', 'terminal']);
    expect(own.overviewCliChoices(undefined, [])).toHaveLength(4);
    expect(own.overviewCliChoices(['claude'], [])).toEqual(['claude', 'terminal']);
    expect(own.overviewCliChoices(['claude'], ['codex'])).toEqual(['claude', 'codex', 'terminal']);
  });

  test('the places are the projects and folders that hold sessions, by name, and the chosen one even when empty', () => {
    world.sessions = [session('a', { projectPath: '/work/zed', project: { id: 'p2', name: 'Zed' } }), session('b', { projectPath: '/work/alpha', project: { id: 'p1', name: 'Alpha' } }), session('c', { projectPath: '/work/alpha', project: { id: 'p1', name: 'Alpha' } }), session('d', { projectPath: '' })];
    const plain = own.overviewPlaceChoices(null);
    expect(plain.projects).toEqual([
      ['project:p1', 'Alpha'],
      ['project:p2', 'Zed'],
    ]);
    expect(plain.folders).toEqual([
      ['folder:/work/alpha', 'alpha'],
      ['folder:/work/zed', 'zed'],
    ]);
    expect(own.overviewPlaceChoices({ kind: 'folder', path: '/work/zed' }).folders).toHaveLength(2);
    expect(own.overviewPlaceChoices({ kind: 'folder', path: '/gone' }).folders).toContainEqual(['folder:/gone', 'label /gone']);
    expect(own.overviewPlaceChoices({ kind: 'project', id: 'p1' }).projects).toHaveLength(2);
    expect(own.overviewPlaceChoices({ kind: 'project', id: 'p9' }).projects).toContainEqual(['project:p9', 'Project']);
    world.app.cachedProjectTreeAll = { projects: [{ id: 'p9', name: 'Nine' }] };
    expect(own.overviewPlaceChoices({ kind: 'project', id: 'p9' }).projects).toContainEqual(['project:p9', 'Nine']);
    world.app.cachedProjectTreeAll = {};
    expect(own.overviewPlaceChoices({ kind: 'project', id: 'p8' }).projects).toContainEqual(['project:p8', 'Project']);
  });

  test('a place is told by its value, both ways', () => {
    expect(own.overviewPlaceValue({ kind: 'folder', path: '/a' })).toBe('folder:/a');
    expect(own.overviewPlaceValue({ kind: 'project', id: 'p' })).toBe('project:p');
    expect(own.overviewPlaceValue(null)).toBe('all');
    expect(own.overviewPlaceValue(undefined)).toBe('all');
    expect(own.overviewPlaceFromValue('folder:/a')).toEqual({ kind: 'folder', path: '/a' });
    expect(own.overviewPlaceFromValue('project:p')).toEqual({ kind: 'project', id: 'p' });
    expect(own.overviewPlaceFromValue('all')).toBeNull();
  });
});

describe('+ New session', () => {
  const project = (id: string, extra: Record<string, unknown> = {}) => ({ id, name: `Project ${id}`, ...extra });

  test('lists the projects, the recent folders and Choose folder, in one menu at the anchor', () => {
    world.app.cachedProjectTree = { projects: [project('p1', { starred: true }), project('p2'), project('p3', { snoozed: true })] };
    world.snoozed = (p) => !!fieldsOf(p).snoozed;
    world.app.cachedProjects = [{ projectPath: '/work/old', sessions: [{ sessionId: 'o' }] }, { projectPath: '/work/new', sessions: [{ sessionId: 'n' }] }, { projectPath: '/work/empty' }, { folder: 'no-path', sessions: [] }];
    world.eventTime = (s) => (fieldsOf(s).sessionId === 'n' ? 20 : 10);
    fns.newSessionItems.mockReturnValue(['submenu']);
    const anchor = document.createElement('button');
    showOverviewNewSession(anchor);
    const items = lastMenu();
    expect(items.map((i) => i.head ?? i.label ?? 'sep')).toEqual(['Projects', 'Project p1', 'Project p2', 'Project p3', 'sep', 'Recent folders', 'label /work/new', 'label /work/old', 'label /work/empty', 'sep', 'Choose folder…']);
    expect(must(items.at(1)).submenu).toEqual(['submenu']);
    expect(must(fns.showContextMenu.mock.calls.at(-1))[1]).toEqual({ anchor });
    must(items.at(6)).onClick?.();
    expect(fns.showNewSessionPopover).toHaveBeenLastCalledWith(world.app.cachedProjects[1], anchor);
  });

  test('Choose folder asks for a folder and goes on to start a session in it', () => {
    const anchor = document.createElement('button');
    showOverviewNewSession(anchor);
    expect(lastMenu().map((i) => i.label)).toEqual(['Choose folder…']);
    must(lastMenu().at(0)).onClick?.();
    must(fns.showAddProjectDialog.mock.calls.at(0))[0].onAdded('/work/fresh');
    expect(fns.showNewSessionPopover).toHaveBeenLastCalledWith({ projectPath: '/work/fresh', folder: expect.any(String) as string, sessions: [] }, anchor);
    world.app.cachedAllProjects = [{ projectPath: '/work/known', folder: 'known', sessions: [{ sessionId: 's' }] }];
    expect(overviewFolderFor('/work/known')).toBe(world.app.cachedAllProjects[0]);
  });

  test('recent folders alone need no separator, and a folder with no event time sorts last', () => {
    world.app.cachedProjects = [
      { projectPath: '/work/quiet', sessions: [{ sessionId: 'q' }] },
      { projectPath: '/work/busy', sessions: [{ sessionId: 'b' }] },
    ];
    world.eventTime = (s) => (fieldsOf(s).sessionId === 'b' ? 5 : 0);
    showOverviewNewSession(document.createElement('button'));
    expect(lastMenu().map((i) => i.head ?? i.label ?? 'sep')).toEqual(['Recent folders', 'label /work/busy', 'label /work/quiet', 'sep', 'Choose folder…']);
  });

  test('a projects list without projects adds no menu head, and more than the limit is cut', () => {
    world.app.cachedProjectTree = {};
    expect(own.overviewMenuProjects()).toEqual([]);
    world.app.cachedProjectTree = { projects: Array.from({ length: 15 }, (_, i) => project(`p${i}`)) };
    expect(own.overviewMenuProjects()).toHaveLength(12);
    world.app.cachedProjects = Array.from({ length: 9 }, (_, i) => ({ projectPath: `/w/${i}`, sessions: [] }));
    expect(own.overviewMenuFolders()).toHaveLength(6);
    world.app.cachedProjects = undefined;
    expect(own.overviewMenuFolders()).toEqual([]);
  });
});

describe('the new session popover', () => {
  test('is kept inside the window, now and when it changes, and nothing happens when it did not open', () => {
    showOverviewNewSessionPopover({ projectPath: '/w' }, document.body);
    expect(fns.showNewSessionPopover).toHaveBeenCalledTimes(1);
    const popover = document.createElement('div');
    popover.className = 'new-session-popover';
    Object.defineProperty(popover, 'offsetWidth', { value: 300 });
    popover.style.left = '5000px';
    document.body.append(popover);
    Object.defineProperty(window, 'innerWidth', { value: 1000, configurable: true });
    showOverviewNewSessionPopover({ projectPath: '/w' }, document.body);
    expect(popover.style.left).toBe('692px');
    popover.style.left = '10px';
    popover.style.top = '3px';
    return Promise.resolve()
      .then(() => {
        popover.style.left = '9000px';
        return Promise.resolve();
      })
      .then(() => expect(popover.style.left).toBe('692px'));
  });

  test('a narrow window keeps it at 8 pixels', () => {
    const popover = document.createElement('div');
    popover.className = 'new-session-popover';
    Object.defineProperty(popover, 'offsetWidth', { value: 300 });
    popover.style.left = '400px';
    document.body.append(popover);
    Object.defineProperty(window, 'innerWidth', { value: 200, configurable: true });
    showOverviewNewSessionPopover({ projectPath: '/w' }, document.body);
    expect(popover.style.left).toBe('8px');
  });
});

describe("the page's start", () => {
  const api = { onSessionDetected: vi.fn<typeof window.api.onSessionDetected>(), onSessionForked: vi.fn<typeof window.api.onSessionForked>() };
  beforeEach(() => {
    api.onSessionDetected.mockReset();
    api.onSessionForked.mockReset();
    window.api = partly<typeof window.api>(api);
  });

  test('waits for the document, then draws the sidebar panel on the Sessions tab and follows ids that change', () => {
    installOverviewPanel();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(state.el).toBe(document.getElementById('overview-panel'));
    const detected = must(api.onSessionDetected.mock.calls.at(0))[0];
    const forked = must(api.onSessionForked.mock.calls.at(0))[0];
    setOverviewSearch({ query: 'q', ids: new Set(['a']) });
    detected('a', 'b');
    forked('a', 'c');
    expect(getOverviewSearch()?.ids).toEqual(new Set(['a', 'b', 'c']));
  });

  test('draws the panel again when the page mounts or unmounts in #main', async () => {
    installOverviewPanel();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    must(document.getElementById('overview-panel')).hidden = false;
    state.el = null;
    must(document.getElementById('main')).append(document.createElement('div'));
    await vi.waitFor(() => expect(state.el).not.toBeNull());
  });

  test('does nothing in a project or session window, and without #main or on another tab', () => {
    world.unavailable = true;
    installOverviewPanel();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(api.onSessionDetected).not.toHaveBeenCalled();
    world.unavailable = false;
    world.app.activeTab = 'projects';
    document.getElementById('main')?.remove();
    window.api = partly<typeof window.api>({});
    installOverviewPanel();
    document.dispatchEvent(new Event('DOMContentLoaded'));
    expect(state.el).toBeNull();
  });
});

describe('what the page reads from the panel', () => {
  test('the sets, the redraws and the menus, read when used', () => {
    const panel = overviewPanel();
    expect(panel.overviewLeftOut).toBe(overviewLeftOut);
    expect(panel.overviewSearchKept).toBe(overviewSearchKept);
    expect(panel.keepInOverviewSearch).toBe(keepInOverviewSearch);
    expect(panel.showOverviewNewSession).toBe(showOverviewNewSession);
  });

  test("the tests' page names reach the search variable and every name the script declared", () => {
    const globals = overviewPanelPage.globals();
    expect(globals.OVP_MESSAGE_SEARCH_MIN).toBe(3);
    expect(Object.keys(globals)).toEqual(expect.arrayContaining(['overviewLeftOut', 'ovPanel', 'showOverviewTab', 'syncOverviewResults']));
    overviewPanelPage.overviewSearch.set({ query: 'x', ids: new Set() });
    expect(overviewPanelPage.overviewSearch.get()?.query).toBe('x');
    expect(getOverviewSearch()?.query).toBe('x');
    expect(overviewPanelPage.calls.overviewPlaceValue).toBe(own.overviewPlaceValue);
  });
});

describe('outside a page', () => {
  test('without a window the panel has no api to ask, without a document the popover and the start do nothing', () => {
    vi.stubGlobal('window', undefined);
    own.loadOverviewClis();
    vi.unstubAllGlobals();
    vi.stubGlobal('document', undefined);
    showOverviewNewSessionPopover({ projectPath: '/w' }, partly<HTMLElement>({}));
    installOverviewPanel();
    vi.unstubAllGlobals();
    expect(fns.showNewSessionPopover).toHaveBeenCalledTimes(1);
    expect(state.clis).toBeNull();
  });

  test('a panel drawn with no element to draw in does nothing, and one in a hidden sidebar element is drawn there', () => {
    panelEl().remove();
    own.renderOverviewPanel();
    expect(state.el).toBeNull();
    setHtml(document.body, '<div id="overview-panel" hidden></div>');
    own.renderOverviewPanel();
    expect(state.el).toBe(panelEl());
  });

  test('a CLI the labels do not know is offered under its own name', () => {
    const calls = overviewPanelPage.calls;
    const choices = calls.overviewCliChoices;
    calls.overviewCliChoices = () => ['claude', 'mystery'];
    try {
      showOverviewPanelIn(panelEl());
      expect([...panelEl().querySelectorAll('.ovp-clis label')].map((label) => label.textContent)).toEqual(['Claude Code', 'mystery']);
    } finally {
      calls.overviewCliChoices = choices;
    }
  });
});
