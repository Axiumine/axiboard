// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Session Overview panel (panel.ts), first part: the tab, where the panel is in sight, the CLIs main reports, the
// search (titles, folders and messages, a later search winning, ids that change), what a search leaves out and
// "Stop N running". The modules it imports are stand-ins (testing/overview-panel-world.ts).
// Run: npx vitest run src/renderer/views/overview/panel.coverage-a.test.tsx
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { must } from '../../../../testing/must';
import { ovPanelOf } from '../../../../testing/overview-stand-ins';
import { partly } from '../../../../testing/stand-in';
import { fns, resetWorld, world } from '../../../../testing/overview-panel-world';
import type { WorldSession } from '../../../../testing/overview-panel-world';
import { deferred, setHtml } from '../../../../testing/test-dom';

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

import { getOverviewSearch, hideOverviewPanelIn, overviewLeftOut, overviewPanelPage, overviewSearchKept, refreshOverviewPanel, refreshOverviewResults, refreshOverviewTab, setOverviewSearch, showOverviewPanelIn, showOverviewTab } from './panel';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

const own = overviewPanelPage.functions;
const state = ovPanelOf(overviewPanelPage.globals());
const api = { getHarnesses: vi.fn(), searchSessions: vi.fn(), onSessionDetected: vi.fn(), onSessionForked: vi.fn() };
const session = (id: string, extra: Partial<WorldSession> = {}): WorldSession => ({ sessionId: id, projectPath: `/work/${id}`, ...extra });
const panelEl = (): HTMLElement => must(document.getElementById('overview-panel'));

beforeEach(() => {
  resetWorld();
  setHtml(document.body, '<div id="main"></div><div id="overview-panel" hidden></div>');
  Object.assign(state, { el: null, timer: 0, seq: 0, clis: null, listsKey: '', frame: 0, sliders: {}, popover: null });
  setOverviewSearch(null);
  overviewLeftOut.clear();
  overviewSearchKept.clear();
  api.getHarnesses.mockReset().mockResolvedValue([
    { id: 'claude', enabled: true },
    { id: 'codex', enabled: false },
  ]);
  api.searchSessions.mockReset().mockResolvedValue(['m1']);
  window.api = partly<typeof window.api>(api);
});

afterEach(() => {
  vi.useRealTimers();
  Reflect.deleteProperty(window, 'api');
});

describe('the Sessions tab', () => {
  test('opens the page when the app is restored, brings the terminals back during a start, and does nothing where there is no overview', () => {
    showOverviewTab();
    expect(fns.openSessionOverview).toHaveBeenCalledTimes(1);
    world.ready = false;
    showOverviewTab();
    expect(fns.restoreTerminalArea).toHaveBeenCalledTimes(1);
    world.unavailable = true;
    showOverviewTab();
    expect(fns.openSessionOverview).toHaveBeenCalledTimes(1);
    expect(fns.restoreTerminalArea).toHaveBeenCalledTimes(1);
  });

  test('the sidebar gives its list to the panel, which is drawn and asks main for the CLIs', async () => {
    showOverviewTab();
    expect(world.els.sessionFilters.style.display).toBe('none');
    expect(world.els.searchBar.style.display).toBe('none');
    expect(world.els.sidebarContent.style.display).toBe('none');
    expect(panelEl().hidden).toBe(false);
    expect(panelEl().querySelector('.ovp-search-input')).not.toBeNull();
    await vi.waitFor(() => expect(state.clis).toEqual(['claude']));
  });

  test('without the panel element the sidebar is left alone', () => {
    panelEl().remove();
    own.showOverviewSidebar();
    expect(world.els.sessionFilters.style.display).toBe('');
  });
});

describe('where the panel is in sight', () => {
  test('a project popover that is on the page wins, the sidebar panel counts when shown, else nowhere', () => {
    expect(own.overviewPanelHost()).toBeNull();
    expect(own.overviewPanelShown()).toBe(false);
    panelEl().hidden = false;
    expect(own.overviewPanelHost()).toBe(panelEl());
    const popover = document.createElement('div');
    state.popover = popover;
    expect(own.overviewPanelHost()).toBe(panelEl());
    document.body.append(popover);
    expect(own.overviewPanelHost()).toBe(popover);
    expect(own.overviewPanelShown()).toBe(true);
  });

  test('showOverviewPanelIn draws the panel in the popover, and hideOverviewPanelIn gives it back to the sidebar', () => {
    showOverviewPanelIn(null);
    expect(state.popover).toBeNull();
    const popover = document.createElement('div');
    document.body.append(popover);
    showOverviewPanelIn(popover);
    expect(popover.querySelector('.ovp-search-input')).not.toBeNull();
    expect(state.el).toBe(popover);
    hideOverviewPanelIn(document.createElement('div'));
    expect(state.popover).toBe(popover);
    hideOverviewPanelIn(popover);
    expect(state.popover).toBeNull();
    expect(state.el).toBeNull();
    state.popover = popover;
    state.el = panelEl();
    hideOverviewPanelIn(popover);
    expect(state.el).toBe(panelEl());
    hideOverviewPanelIn(null);
    expect(state.popover).toBeNull();
  });

  test('a refresh draws the page and the panel when it is in sight, and the results bar only once the panel is built', () => {
    refreshOverviewTab({ resort: true });
    expect(fns.refreshSessionOverview).toHaveBeenCalledWith({ resort: true });
    expect(state.el).toBeNull();
    refreshOverviewPanel();
    expect(state.el).toBeNull();
    refreshOverviewResults();
    panelEl().hidden = false;
    refreshOverviewPanel();
    expect(state.el).toBe(panelEl());
    setOverviewSearch({ query: 'q', ids: new Set() });
    world.results = { total: 3, runningIds: ['a'] };
    refreshOverviewResults();
    expect(must(panelEl().querySelector('.ovp-results-count')).textContent).toBe('3 results');
  });
});

describe('the CLIs main reports', () => {
  test('a page without the call, a reply with none or an error leaves every CLI on offer', async () => {
    Reflect.deleteProperty(window, 'api');
    own.loadOverviewClis();
    window.api = partly<typeof window.api>({});
    own.loadOverviewClis();
    api.getHarnesses.mockResolvedValueOnce(null);
    window.api = partly<typeof window.api>(api);
    own.loadOverviewClis();
    await vi.waitFor(() => expect(state.clis).toEqual([]));
    state.clis = null;
    api.getHarnesses.mockRejectedValueOnce(new Error('x'));
    own.loadOverviewClis();
    await Promise.resolve();
    expect(state.clis).toBeNull();
  });
});

describe('the search', () => {
  const deps = (over: Partial<Parameters<typeof own.overviewSearchIds>[1]> = {}): Parameters<typeof own.overviewSearchIds>[1] => ({
    sessions: [session('a', { name: 'Fix the parser' }), session('b', { projectPath: '/work/parser-lib' }), session('c')],
    folderOf: (s) => ({ key: s.projectPath ?? '', label: (s.projectPath ?? '').split('/').pop() ?? '' }),
    search: { inMessages: false, which: 'first', n: 1 },
    searchMessages: null,
    ...over,
  });

  test('finds sessions by title and by folder name, from the first character', async () => {
    expect([...(await own.overviewSearchIds('parser', deps()))].sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
    expect([...(await own.overviewSearchIds('  ', deps()))]).toEqual([]);
    expect([...(await own.overviewSearchIds(undefined, deps()))]).toEqual([]);
    expect([...(await own.overviewSearchIds('c', deps({ folderOf: vi.fn() })))]).toEqual([]);
  });

  test('with Search in messages it adds what the messages say, from 3 characters, and keeps the titles when main fails', async () => {
    const searchMessages = vi.fn<NonNullable<Parameters<typeof own.overviewSearchIds>[1]['searchMessages']>>().mockResolvedValue(['m1', 'm2']);
    const messages = deps({ search: { inMessages: true, which: 'last', n: 2 }, searchMessages });
    expect([...(await own.overviewSearchIds('pars', messages))].sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b', 'm1', 'm2']);
    expect(searchMessages).toHaveBeenCalledWith('pars', { which: 'last', n: 2 });
    searchMessages.mockClear();
    expect((await own.overviewSearchIds('pa', messages)).has('m1')).toBe(false);
    expect(searchMessages).not.toHaveBeenCalled();
    searchMessages.mockRejectedValueOnce(new Error('index'));
    expect([...(await own.overviewSearchIds('parser', messages))].sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
    searchMessages.mockResolvedValueOnce(null);
    expect([...(await own.overviewSearchIds('parser', messages))].sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
    expect([...(await own.overviewSearchIds('parser', deps({ search: { inMessages: true, which: 'first', n: 1 } })))].sort((a, b) => a.localeCompare(b))).toEqual(['a', 'b']);
  });

  test("runs the query over the page's sessions, ends on an empty one, and drops a search overtaken by a later one", async () => {
    world.sessions = [session('a', { name: 'alpha' }), session('b', { name: 'beta' })];
    await own.runOverviewSearch('alpha');
    expect(getOverviewSearch()).toEqual({ query: 'alpha', ids: new Set(['a']) });
    world.prefs.search.inMessages = true;
    await own.runOverviewSearch('alpha');
    expect(api.searchSessions).toHaveBeenCalledWith('alpha', { which: 'first', n: 1 });
    expect(getOverviewSearch()?.ids).toEqual(new Set(['a', 'm1']));
    const slow = deferred<string[]>();
    api.searchSessions.mockReturnValueOnce(slow.promise);
    const first = own.runOverviewSearch('beta');
    await own.runOverviewSearch('alpha');
    slow.resolve(['late']);
    await first;
    expect(getOverviewSearch()?.query).toBe('alpha');
    await own.runOverviewSearch('');
    expect(getOverviewSearch()).toBeNull();
    await own.runOverviewSearch(null);
  });

  test('a page whose api cannot search finds titles only', async () => {
    window.api = partly<typeof window.api>({});
    world.prefs.search.inMessages = true;
    world.sessions = [session('a', { name: 'alpha' })];
    await own.runOverviewSearch('alpha');
    expect(getOverviewSearch()?.ids).toEqual(new Set(['a']));
    Reflect.deleteProperty(window, 'api');
    await own.runOverviewSearch('alpha');
    expect(getOverviewSearch()?.query).toBe('alpha');
  });
});
