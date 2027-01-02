// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A row picked in the sidebar's list while the Terminals are on screen: the Projects tab takes over.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { buildTabsPage } from '../../../../testing/apptest-layout';
import { byId, must } from '../../../../testing/must';
import { peekTab } from './list-in-sight';
import { lightTabs } from './sidebar-areas';
import { app, ELEMENT_IDS, LAST_TAB_KEY } from './state';
import { startTabs } from './tabs';

const doubles = vi.hoisted(() => ({
  closeSessionOverview: vi.fn(),
  refreshSidebar: vi.fn(),
  showNewProject: vi.fn(),
  showNewSession: vi.fn(),
  wireListSwitch: vi.fn<typeof import('./list-switch').wireListSwitch>(),
  leaveProjectViews: vi.fn<() => void>(),
  hideAgentViewer: vi.fn<() => void>(),
  pressedInColumn: vi.fn(() => false),
  wireCompactSidebar: vi.fn<typeof import('../../views/sidebar/compact').wireCompactSidebar>(),
}));
vi.mock('./sidebar-controls', () => ({ refreshSidebar: doubles.refreshSidebar, resetSearchExclusions: vi.fn(), updateSearchActions: vi.fn() }));
vi.mock('./list-switch', () => ({ wireListSwitch: doubles.wireListSwitch, isListTab: (tab: string) => tab === 'projects' || tab === 'stats', paintListSwitch: vi.fn() }));
vi.mock('../../views/sidebar/compact', () => ({ closeListOver: vi.fn(), pressedInColumn: doubles.pressedInColumn, wireCompactSidebar: doubles.wireCompactSidebar }));
vi.mock('../../views/project-page/routing', async (original) => ({ ...(await original<object>()), leaveProjectViews: doubles.leaveProjectViews }));
vi.mock('./agent-viewer', async (original) => ({ ...(await original<object>()), hideAgentViewer: doubles.hideAgentViewer }));
vi.mock('../../views/overview/panel', async (original) => ({ ...(await original<object>()), overviewPanel: () => ({ showOverviewNewSession: doubles.showNewSession }), showOverviewTab: vi.fn() }));
vi.mock('../../views/new-project/NewProjectDialog', () => ({ showNewProjectDialog: doubles.showNewProject }));
vi.mock('../../views/overview/overview', () => ({ closeSessionOverview: doubles.closeSessionOverview }));
vi.mock('../../views/grid/grid-view', () => ({ initGridObservers: vi.fn(), handleSessionNavKey: vi.fn(), isSessionNavKey: vi.fn(), isTextEditingTarget: vi.fn(), toggleGridView: vi.fn() }));
vi.mock('../keymap/keymap', () => ({ registerKeys: vi.fn() }));
vi.mock('@xterm/xterm', () => ({ Terminal: vi.fn() }));
vi.mock('@xterm/addon-fit', () => ({ FitAddon: vi.fn() }));

/** A row of the list of class `row`, with what is picked in it: `tag` inside. Returns what is picked. */
const row = (className: string, tag: 'span' | 'button' = 'span'): HTMLElement => {
  const holder = document.createElement('div');
  holder.className = className;
  const picked = holder.appendChild(document.createElement(tag));
  byId(ELEMENT_IDS.sidebarContent).replaceChildren(holder);
  return picked;
};

beforeEach(() => {
  vi.useFakeTimers();
  buildTabsPage(ELEMENT_IDS);
  app.activeTab = 'plans';
  localStorage.clear();
  document.body.insertAdjacentHTML('beforeend', '<select id="projects-group-select"></select>');
  vi.clearAllMocks();
  startTabs();
});

afterEach(() => {
  vi.useRealTimers();
  document.body.innerHTML = '';
});

test('a row picked over the Terminals opens under its project, on the Projects tab', () => {
  const session = row('session-item');
  app.activeTab = 'sessions';
  session.click();
  expect(doubles.closeSessionOverview).toHaveBeenCalledWith('session');
  expect(app.activeTab).toBe('projects');
  expect(localStorage.getItem(LAST_TAB_KEY)).toBe('projects');
});

test('a button of a row, or what is no row, leaves the Terminals on screen', () => {
  const button = row('session-item', 'button');
  app.activeTab = 'sessions';
  button.click();
  row('sessions-heading').click();
  expect(app.activeTab).toBe('sessions');
  expect(doubles.closeSessionOverview).not.toHaveBeenCalled();
});

test('on another tab a row picked changes no tab', () => {
  row('proj-row').click();
  expect(app.activeTab).toBe('plans');
});

test('the grouping beside the search field, the switch and its New session draw the list and ask for a session', () => {
  must(document.getElementById('projects-group-select')).dispatchEvent(new Event('change'));
  const [ports] = must(doubles.wireListSwitch.mock.calls[0]);
  ports.redraw();
  const anchor = document.createElement('button');
  ports.newSession(anchor);
  expect(doubles.refreshSidebar).toHaveBeenCalledTimes(2);
  expect(doubles.showNewSession).toHaveBeenCalledWith(anchor);
  ports.newProject();
  expect(doubles.showNewProject).toHaveBeenCalledOnce();
});

test('a tab pressed in the column of a compact sidebar opens its list, and the page stays', () => {
  doubles.pressedInColumn.mockReturnValueOnce(true);
  must(document.querySelector<HTMLElement>('.sidebar-tab[data-tab="memory"]')).click();
  expect(app.activeTab).toBe('plans');
});

test('a pick in a list over the page brings the tab of that list into use, and closes what the page showed of the other', () => {
  const [{ picked }] = must(doubles.wireCompactSidebar.mock.calls[0]);
  app.activeTab = 'projects';
  picked('stats');
  expect(app.activeTab).toBe('projects');
  picked('memory');
  expect(app.activeTab).toBe('memory');
  expect(doubles.leaveProjectViews).toHaveBeenCalledOnce();
  app.activeTab = 'agents';
  picked('memory');
  expect([app.activeTab, doubles.hideAgentViewer.mock.calls.length]).toEqual(['memory', 1]);
  picked('agents');
  // The agents are one of the tabs the next start opens on.
  expect(localStorage.getItem(LAST_TAB_KEY)).toBe('agents');
  expect([app.activeTab, doubles.hideAgentViewer.mock.calls.length, doubles.leaveProjectViews.mock.calls.length]).toEqual(['agents', 1, 1]);
});

test('the switch over a list looked at from the column says which of the two lists it is', () => {
  document.body.insertAdjacentHTML('beforeend', '<div class="list-seg"><button class="sidebar-tab" data-tab="memory"></button></div>');
  const over = must(document.querySelector('.list-seg .sidebar-tab'));
  const strip = must(document.querySelector('#sidebar-tabs .sidebar-tab[data-tab="plans"]'));
  app.activeTab = 'plans';
  peekTab('memory');
  lightTabs('plans');
  expect([over.classList.contains('active'), strip.classList.contains('active')]).toEqual([true, true]);
  peekTab(null);
  lightTabs('plans');
  expect(over.classList.contains('active')).toBe(false);
});
