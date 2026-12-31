// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Agents tab of the sidebar: its list, its search and order, the agent's page brought back when the tab is picked
// again, and taken off the main area by another page.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildTabsPage } from '../../../../testing/apptest-layout';
import { dropApi, setApi } from '../../../../testing/apptest-window';
import { byId, first, instance } from '../../../../testing/must';
import { app, ELEMENT_IDS } from './state';
import { startTabs } from './tabs';

const doubles = vi.hoisted(() => ({ showAgentPage: vi.fn(), showAgentsList: vi.fn() }));
vi.mock('../../views/agent-profiles/agents-page', () => doubles);
vi.mock('../../views/grid/grid-view', () => ({ handleSessionNavKey: vi.fn(), initGridObservers: vi.fn(), isSessionNavKey: vi.fn(), isTextEditingTarget: vi.fn(), toggleGridView: vi.fn() }));
vi.mock('../../views/overview/panel', () => ({ showOverviewTab: vi.fn() }));
vi.mock('../../views/overview/overview', () => ({ closeSessionOverview: vi.fn() }));
vi.mock('../../views/stats/island', () => ({ loadStats: vi.fn() }));
vi.mock('../../views/sidebar/reveal', () => ({ withReveal: (_name: string, fn: unknown) => fn }));
vi.mock('./sidebar-controls', () => ({ resetSearchExclusions: vi.fn(), updateSearchActions: vi.fn() }));
vi.mock('../../views/project-page/routing', () => ({ leaveProjectViews: vi.fn(), showProjectHome: vi.fn() }));
vi.mock('../../views/plans/controller', () => ({ hideAllViewers: vi.fn(), loadPlans: vi.fn() }));
vi.mock('./projects', () => ({ loadProjects: vi.fn(() => Promise.resolve()) }));
vi.mock('../keymap/keymap', () => ({ registerKeys: vi.fn() }));
vi.mock('@xterm/xterm', () => ({
  Terminal: class {
    loadAddon = vi.fn();
    open = vi.fn();
    write = vi.fn();
    dispose = vi.fn();
  },
}));

const tab = (name: string): HTMLElement => first(document, `.sidebar-tab[data-tab="${name}"]`);
const search = (): HTMLInputElement => instance(byId('search-input'), HTMLInputElement);

beforeEach(() => {
  vi.useFakeTimers();
  vi.clearAllMocks();
  buildTabsPage(ELEMENT_IDS);
  byId('sidebar-tabs').insertAdjacentHTML('beforeend', '<button class="sidebar-tab" data-tab="agents"></button>');
  document.body.insertAdjacentHTML('beforeend', '<div id="agent-viewer"></div>');
  setApi({});
  app.activeTab = 'sessions';
  startTabs();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
  dropApi();
});

test('shows the list with its search and order beside it, and brings the page back when picked again', () => {
  tab('agents').click();
  expect(app.activeTab).toBe('agents');
  expect(byId('agents-content').style.display).toBe('');
  expect(search().placeholder).toBe('Search agents...');
  expect(byId('search-bar').classList.contains('with-order')).toBe(true);
  expect(doubles.showAgentsList).toHaveBeenCalledTimes(1);
  tab('agents').click();
  expect(doubles.showAgentPage).toHaveBeenCalledTimes(1);
  expect(doubles.showAgentsList).toHaveBeenCalledTimes(1);
  tab('sessions').click();
  expect(byId('agents-content').style.display).toBe('none');
  expect(byId('search-bar').classList.contains('with-order')).toBe(false);
});

test("the Stats page takes the agent's page off the main area", () => {
  tab('agents').click();
  byId('agent-viewer').style.display = 'flex';
  tab('stats').click();
  expect(byId('agent-viewer').style.display).toBe('none');
});

test('lights the tab picked, never the buttons of the pages, which name no tab', () => {
  byId('sidebar-tabs').insertAdjacentHTML('beforeend', '<button class="sidebar-tab" id="a-page"></button>');
  for (const name of ['agents', 'sessions']) {
    tab(name).click();
    expect(tab(name).classList.contains('active')).toBe(true);
    expect(byId('a-page').classList.contains('active')).toBe(false);
  }
});
