// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The bar of a project's Sessions tab: what it shows for each view, the chat behind Chat, Add to split, Stop N running and
// the "Filter & view" popover. The neighbours are stand-ins (sessions-tab.scenarios.ts).
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { m, P, Q, SESSIONS, barOf, btn, openSession, resetWorld } from './sessions-tab.scenarios';

vi.mock('../../terminal/terminal-manager', async () => (await import('./sessions-tab.scenarios')).factories.terminalManager());
vi.mock('../../app/shell/sidebar-controls', async () => (await import('./sessions-tab.scenarios')).factories.sidebarControls());
vi.mock('../../ui/context-menu', async () => (await import('./sessions-tab.scenarios')).factories.contextMenu());
vi.mock('../plans/controller', async () => (await import('./sessions-tab.scenarios')).factories.plansController());
vi.mock('../project-page/routing', async () => (await import('./sessions-tab.scenarios')).factories.routing());
vi.mock('../tiles/tile-view', async () => (await import('./sessions-tab.scenarios')).factories.tileView());
vi.mock('../projects/helpers-island', async () => (await import('./sessions-tab.scenarios')).factories.helpersIsland());
vi.mock('../project-flows/island', async () => (await import('./sessions-tab.scenarios')).factories.flowsIsland());
vi.mock('../overview/overview', async () => (await import('./sessions-tab.scenarios')).factories.overview());
vi.mock('../overview/panel', async () => (await import('./sessions-tab.scenarios')).factories.overviewPanel());

import * as tab from './sessions-tab';
import { app } from '../../app/shell/state';
import { setSessionWindowInfo } from '../../app/shell/window-mode';
import { must, instance } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

beforeEach(() => {
  resetWorld(tab.sessionsTab);
});

afterEach(() => {
  tab.closeSessionsViewPopover();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const area = (): HTMLElement => must(document.getElementById('terminal-area'));

test('the bar follows the project: no project puts the buttons back, shuts the popover and the chat', () => {
  tab.syncSessionsBar();
  expect(tab.sessionsTab.bar).not.toBeNull();
  tab.placeSessionsBarButtons(true);
  area().classList.add('sessions-chat');
  m.ui.working = false;
  const frame = vi.spyOn(window, 'requestAnimationFrame').mockImplementation((cb) => {
    cb(0);
    return 0;
  });
  const resized = vi.fn();
  window.addEventListener('resize', resized);
  tab.syncSessionsBar();
  window.removeEventListener('resize', resized);
  expect(barOf().querySelector('.ax-session-tools')?.children).toHaveLength(0);
  expect(area().classList.contains('sessions-chat')).toBe(false);
  expect(frame).toHaveBeenCalled();
  expect(resized).toHaveBeenCalledTimes(1);
});

test('in a session window the bar is left alone', () => {
  setSessionWindowInfo({ sessionId: 'a' });
  tab.syncSessionsBar();
  expect(tab.sessionsTab.bar).toBeNull();
  tab.refreshSessionsBar();
});

test('refreshing before the bar exists, or with no project, does nothing', () => {
  tab.refreshSessionsBar();
  tab.buildSessionsBar();
  m.ui.working = false;
  tab.refreshSessionsBar();
  expect(btn('[data-mode="terminal"]').getAttribute('aria-pressed')).toBeNull();
});

test('Terminal view: the switch shows it, Add to split is on when another session can be added, Stop shows what runs', () => {
  openSession('a');
  openSession('b');
  app.activeSessionId = 'a';
  m.flows.runningWorkInProject = vi.fn().mockReturnValue({ sessions: [SESSIONS.a, SESSIONS.b], busy: [SESSIONS.a] });
  tab.syncSessionsBar();
  expect(btn('[data-mode="terminal"]').className).toBe('active');
  expect(btn('.ax-add').disabled).toBe(false);
  expect(btn('.ax-stop').hidden).toBe(false);
  expect(btn('.ax-stop').textContent).toBe('Stop 2 running');
  expect(btn('[data-mode="chat"]').disabled).toBe(false);
  expect(barOf().classList.contains('ax-cards')).toBe(false);
  expect(barOf().classList.contains('ax-chat')).toBe(false);
  expect(barOf().querySelector('.ax-session-tools')?.children).toHaveLength(2);
});

test('Chat is off with a plain terminal session in focus, and says so', () => {
  openSession('sh');
  app.activeSessionId = 'sh';
  tab.setSessionsTabMode(P, 'chat');
  tab.syncSessionsBar();
  expect(btn('[data-mode="chat"]').disabled).toBe(true);
  expect(btn('[data-mode="chat"]').title).toContain('A plain terminal session has no chat');
  expect(btn('[data-mode="terminal"]').className).toBe('active');
});

test('Chat is off with nothing of the project in focus, with another sentence', () => {
  openSession('a');
  app.activeSessionId = 'e';
  tab.syncSessionsBar();
  expect(btn('[data-mode="chat"]').title).toContain('No session with a coding agent is open');
});

test('Cards view: Sort shows the preference, the order and the count of the choices that are on, Chat waits for an agent', () => {
  openSession('sh');
  m.overview.open = true;
  m.overview.scope = 'p';
  m.overview.prefs.sort = { by: 'name', dir: 'asc' };
  m.overview.applied.filters = { status: 'running', pinned: 'yes', clis: ['claude'], period: 'week', place: 'x' };
  m.overview.applied.includeClosed = true;
  m.panel.search = 'needle';
  tab.syncSessionsBar();
  expect(btn('[data-mode="cards"]').className).toBe('active');
  expect(barOf().classList.contains('ax-cards')).toBe(true);
  expect(instance(btn('.ax-sort'), HTMLSelectElement).value).toBe('name');
  expect(btn('.ax-dir').className).toBe('ax-icon-btn ax-dir active');
  expect(btn('.ax-badge').hidden).toBe(false);
  expect(btn('.ax-badge').textContent).toBe('7');
  expect(btn('[data-mode="chat"]').disabled).toBe(true);
  expect(btn('.ax-add').disabled).toBe(true);
});

test('Cards view with no choice on hides the count, and a Sort in focus is left as it is', () => {
  openSession('a');
  m.overview.open = true;
  m.overview.scope = 'p';
  tab.syncSessionsBar();
  expect(btn('.ax-badge').hidden).toBe(true);
  expect(btn('[data-mode="chat"]').disabled).toBe(false);
  const sort = instance(btn('.ax-sort'), HTMLSelectElement);
  const before = sort.value;
  sort.focus();
  m.overview.prefs.sort.by = 'name';
  tab.refreshSessionsBar();
  expect(sort.value).toBe(before);
  sort.blur();
  tab.refreshSessionsBar();
  expect(sort.value).toBe('name');
});

test("the bar's buttons do what they say", async () => {
  openSession('a');
  openSession('b');
  app.activeSessionId = 'a';
  m.flows.runningWorkInProject = vi.fn().mockReturnValue({ sessions: [SESSIONS.a], busy: [] });
  m.flows.confirmStopWork.mockResolvedValue(true);
  m.flows.stopRunningWork.mockResolvedValue(undefined);
  tab.syncSessionsBar();

  fireEvent.click(btn('[data-mode="cards"]'));
  expect(m.openSessionOverview).toHaveBeenCalledWith({ projectId: 'p' });
  fireEvent.click(btn('[data-mode="chat"]'));
  expect(tab.sessionsTabMode(P)).toBe('chat');
  fireEvent.click(btn('[data-mode="terminal"]'));
  expect(tab.sessionsTabMode(P)).toBe('terminal');
  fireEvent.click(must(barOf().querySelector<HTMLElement>('.ax-seg')));
  m.ui.working = false;
  fireEvent.click(btn('[data-mode="cards"]'));
  m.ui.working = true;

  fireEvent.change(btn('.ax-sort'), { target: { value: 'name' } });
  expect(m.setOverviewPrefs).toHaveBeenLastCalledWith({ sort: { by: 'name' } });
  fireEvent.click(btn('.ax-dir'));
  expect(m.setOverviewPrefs).toHaveBeenLastCalledWith({ sort: { dir: 'asc' } });
  m.overview.prefs.sort.dir = 'asc';
  fireEvent.click(btn('.ax-dir'));
  expect(m.setOverviewPrefs).toHaveBeenLastCalledWith({ sort: { dir: 'desc' } });
  fireEvent.click(btn('.ax-resort'));
  expect(m.refreshSessionOverview).toHaveBeenCalledWith({ resort: true });

  fireEvent.click(btn('.ax-add'));
  expect(m.showContextMenu).toHaveBeenCalledTimes(1);
  const [items] = must(m.showContextMenu.mock.calls[0]);
  expect(items.map((i) => i.label)).toEqual(['title b']);
  items[0]?.onClick();
  expect(m.placeTileSplit).toHaveBeenCalledWith('a', 'b');

  m.refreshSidebar.mockClear();
  fireEvent.click(btn('.ax-stop'));
  await vi.waitFor(() => expect(m.flows.stopRunningWork).toHaveBeenCalledTimes(1));
  await vi.waitFor(() => expect(m.refreshSidebar).toHaveBeenCalledTimes(1));
});

test("Add to split offers the open sessions not on screen: none with Cards open or another project in focus, the split's panes are left out", () => {
  openSession('a');
  openSession('b');
  openSession('sh');
  openSession('d');
  expect(tab.addToSplitCandidates(null)).toEqual([]);
  expect(tab.addToSplitCandidates(P)).toEqual([]);
  app.activeSessionId = 'd';
  expect(tab.addToSplitCandidates(P)).toEqual([]);
  app.activeSessionId = 'a';
  expect(tab.addToSplitCandidates(P).map((s) => s.sessionId)).toEqual(['b', 'sh']);
  m.tileState.tree = { split: 'row', ratio: 0.5, a: { session: 'a' }, b: { session: 'b' } };
  expect(tab.addToSplitCandidates(P).map((s) => s.sessionId)).toEqual(['sh']);
  m.tileState.tree = { split: 'row', ratio: 0.5, a: { session: 'b' }, b: { session: 'sh' } };
  expect(tab.addToSplitCandidates(P).map((s) => s.sessionId)).toEqual(['b', 'sh']);
  openSession('b', { shadow: true });
  expect(tab.addToSplitCandidates(P).map((s) => s.sessionId)).toEqual(['sh']);
  m.overview.open = true;
  m.overview.scope = 'p';
  expect(tab.addToSplitCandidates(P)).toEqual([]);
});

test('the Add to split menu stays shut when there is nothing to add', () => {
  openSession('a');
  app.activeSessionId = 'a';
  tab.showAddToSplitMenu(document.body);
  expect(m.showContextMenu).not.toHaveBeenCalled();
  m.ui.working = false;
  tab.showAddToSplitMenu(document.body);
  expect(m.showContextMenu).not.toHaveBeenCalled();
});

test('the running sessions of a project, mid-turn ones marked; none without the flows or a project', () => {
  expect(tab.projectRunningSessions(null)).toEqual({ sessions: [], tasks: [], busy: [] });
  m.flows.runningWorkInProject = vi.fn().mockReturnValue({ sessions: [SESSIONS.a], busy: [SESSIONS.b], tasks: ['ignored'] });
  expect(tab.projectRunningSessions(P)).toEqual({ sessions: [SESSIONS.a], tasks: [], busy: [SESSIONS.b] });
  m.flows.runningWorkInProject = undefined;
  expect(tab.projectRunningSessions(P)).toEqual({ sessions: [], tasks: [], busy: [] });
});

test('Stop N running asks first and stops nothing for a refusal or when nothing runs', async () => {
  await tab.stopProjectSessions(P);
  expect(m.flows.confirmStopWork).not.toHaveBeenCalled();
  m.flows.runningWorkInProject = vi.fn().mockReturnValue({ sessions: [SESSIONS.a], busy: [] });
  m.flows.confirmStopWork.mockResolvedValue(false);
  await tab.stopProjectSessions(P);
  expect(m.flows.stopRunningWork).not.toHaveBeenCalled();
  m.flows.confirmStopWork.mockResolvedValue(true);
  await tab.stopProjectSessions(Q);
  expect(m.flows.stopRunningWork).toHaveBeenCalledWith({ sessions: [SESSIONS.a], tasks: [], busy: [] });
});

test('a click on a button of the switch that names no known view does nothing', () => {
  openSession('a');
  app.activeSessionId = 'a';
  tab.syncSessionsBar();
  btn('[data-mode="cards"]').dataset.mode = 'unknown';
  fireEvent.click(btn('[data-mode="unknown"]'));
  expect(m.openSessionOverview).not.toHaveBeenCalled();
  expect(m.showSession).not.toHaveBeenCalled();
});

test('a bar whose terminal area left the page can still be refreshed', () => {
  openSession('a');
  app.activeSessionId = 'a';
  tab.syncSessionsBar();
  document.getElementById('terminal-area')?.remove();
  expect(() => tab.refreshSessionsBar()).not.toThrow();
});

test('a bar that goes away while it is being refreshed is not drawn into', () => {
  openSession('a');
  app.activeSessionId = 'a';
  tab.syncSessionsBar();
  const bar = must(tab.sessionsTab.bar);
  const html = bar.innerHTML;
  m.flows.runningWorkInProject = vi.fn(() => {
    tab.sessionsTab.bar = null;
    return { sessions: [SESSIONS.a], busy: [] };
  });
  tab.refreshSessionsBar();
  expect(bar.innerHTML).toBe(html);
});
