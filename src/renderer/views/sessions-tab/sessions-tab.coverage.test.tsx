// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// A project's Sessions tab: the three views and how each shows a session, the bar and the chat under it, Add to split and
// Stop N running. The overview, the tiles, the terminals and the project pages it reaches are stand-ins (sessions-tab.scenarios.ts).
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { m, P, Q, SESSIONS, barOf, openSession, page, resetWorld, sessionOf } from './sessions-tab.scenarios';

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
import { app, openSessions } from '../../app/shell/state';
import { setProjectWindowInfo, setSessionWindowInfo } from '../../app/shell/window-mode';
import { partly } from '../../../../testing/stand-in';
import { must } from '../../../../testing/must';
import type { TerminalEntry } from '../../terminal/terminal-manager';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

beforeEach(() => resetWorld(tab.sessionsTab));

afterEach(() => {
  tab.closeSessionsViewPopover();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

test('the mode of a project is Terminal until set; an unknown mode or no project changes nothing', () => {
  expect(tab.sessionsTabMode(P)).toBe('terminal');
  expect(tab.sessionsTabMode(null)).toBe('terminal');
  expect(tab.sessionsTabProjectId(P)).toBe('p');
  expect(tab.sessionsTabProjectId('p')).toBe('p');
  expect(tab.sessionsTabProjectId(undefined)).toBeNull();
  tab.setSessionsTabMode(P, 'cards');
  tab.setSessionsTabMode(null, 'cards');
  tab.setSessionsTabMode(Q, 'split');
  expect(tab.sessionsTabMode('p')).toBe('cards');
  expect(tab.sessionsTabMode(Q)).toBe('terminal');
  expect(tab.sessionsTab.modes.size).toBe(1);
});

test('the tab is unavailable in a project window and in a session window', () => {
  expect(tab.sessionsTabUnavailable()).toBe(false);
  setProjectWindowInfo({ projectId: 'p' });
  expect(tab.sessionsTabUnavailable()).toBe(true);
  setProjectWindowInfo(null);
  setSessionWindowInfo({ sessionId: 'a' });
  expect(tab.sessionsTabUnavailable()).toBe(true);
});

test('the open sessions of a project: live, not archived, its own; the session map wins over the entry', () => {
  openSession('a');
  openSession('b', { closed: true });
  openSession('c');
  openSession('d');
  openSessions.set('x', partly<TerminalEntry>({}));
  openSessions.set('a2', partly<TerminalEntry>({ session: sessionOf('a') }));
  expect(tab.projectOpenSessions(P).map((s) => s.sessionId)).toEqual(['a', 'a']);
  expect(tab.projectOpenSessions(null)).toEqual([]);
  expect(tab.projectHasOpenSessions(P)).toBe(true);
  expect(tab.projectHasOpenSessions({ id: 'zzz', name: 'Nobody' })).toBe(false);
  expect(tab.projectHasOpenSessions(undefined)).toBe(false);
});

test('Cards are open for the project the overview is scoped to', () => {
  expect(tab.projectCardsOpen(P)).toBe(false);
  expect(tab.projectCardsOpen(null)).toBe(false);
  m.overview.open = true;
  m.overview.scope = 'p';
  expect(tab.projectCardsOpen(P)).toBe(true);
  expect(tab.projectCardsOpen('p')).toBe(true);
  expect(tab.projectCardsOpen(Q)).toBe(false);
});

test("showing Cards puts the project's page around the overview", () => {
  tab.showProjectCards(null);
  setProjectWindowInfo({});
  tab.showProjectCards(P);
  expect(m.openSessionOverview).not.toHaveBeenCalled();
  setProjectWindowInfo(null);

  tab.showProjectCards(P);
  expect(tab.sessionsTabMode(P)).toBe('cards');
  expect(m.hideAllViewers).toHaveBeenCalled();
  expect(m.enterWorking).toHaveBeenCalledWith(P, null);
  expect(m.openSessionOverview).toHaveBeenCalledWith({ projectId: 'p' });
  expect(tab.sessionsTab.bar).not.toBeNull();
});

test('Cards still open with the page gone come back; with the page there nothing is redone', () => {
  m.overview.open = true;
  m.overview.scope = 'p';
  m.ui.working = false;
  tab.showProjectCards(P);
  expect(m.enterWorking).toHaveBeenCalledTimes(1);
  expect(m.hideAllViewers).not.toHaveBeenCalled();
  expect(m.openSessionOverview).not.toHaveBeenCalled();
  m.enterWorking.mockClear();
  m.ui.working = true;
  tab.showProjectCards(P);
  expect(m.enterWorking).not.toHaveBeenCalled();
});

test('Terminal shows the session asked for, else the remembered one, else the one in focus, else the first', () => {
  for (const id of ['a', 'b', 'sh']) openSession(id);
  tab.showProjectTerminal(null);
  tab.showProjectTerminal(P, 'b');
  expect(m.showSession).toHaveBeenLastCalledWith('b');
  m.helpers.projectTabSession.mockReturnValue(SESSIONS.sh);
  tab.showProjectTerminal(P);
  expect(m.showSession).toHaveBeenLastCalledWith('sh');
  m.helpers.projectTabSession.mockReturnValue(SESSIONS.d);
  app.activeSessionId = 'b';
  tab.showProjectTerminal(P, 'unknown');
  expect(m.showSession).toHaveBeenLastCalledWith('b');
  app.activeSessionId = 'zzz';
  tab.showProjectTerminal(P);
  expect(m.showSession).toHaveBeenLastCalledWith('a');
  expect(tab.sessionsTabMode(P)).toBe('terminal');
});

test('Terminal with Cards open closes them, and with the chat on refreshes the bar first', () => {
  openSession('a');
  m.overview.open = true;
  m.overview.scope = 'p';
  tab.showProjectTerminal(P);
  expect(m.closeSessionOverview).toHaveBeenCalledWith('session');

  tab.buildSessionsBar();
  must(document.getElementById('terminal-area')).classList.add('sessions-chat');
  m.overview.open = false;
  app.activeSessionId = 'a';
  tab.showProjectTerminal(P);
  expect(document.getElementById('terminal-area')?.classList.contains('sessions-chat')).toBe(false);
});

test('with no session to show the project goes to its Overview tab, and Chat falls back to Terminal', () => {
  tab.showProjectTerminal(P);
  expect(m.helpers.setProjectTab).toHaveBeenCalledWith(P, 'overview');
  expect(m.showProjectOverview).toHaveBeenCalledTimes(1);
  openSession('sh');
  tab.showProjectChat(P);
  expect(tab.sessionsTabMode(P)).toBe('terminal');
  expect(m.showSession).not.toHaveBeenCalled();
  tab.showProjectChat(null);
  setProjectWindowInfo({});
  tab.showProjectChat(P);
  expect(m.helpers.setProjectTab).toHaveBeenCalledTimes(2);
});

test('Chat shows a session with an agent and keeps its mode, refreshing the bar', () => {
  openSession('sh');
  openSession('b');
  tab.buildSessionsBar();
  app.activeSessionId = 'b';
  tab.showProjectChat(P);
  expect(m.showSession).toHaveBeenCalledWith('b');
  expect(tab.sessionsTabMode(P)).toBe('chat');
  expect(document.getElementById('terminal-area')?.classList.contains('sessions-chat')).toBe(true);
});

test("leaving the cards: the session shows, or the project's Terminal when none is named", () => {
  openSession('a');
  tab.setSessionsTabMode(P, 'cards');
  tab.leaveProjectCards('p', 'a');
  expect(tab.sessionsTabMode(P)).toBe('terminal');
  expect(m.closeSessionOverview).toHaveBeenCalledWith('session');
  expect(m.showSession).toHaveBeenCalledWith('a');

  tab.setSessionsTabMode(P, 'cards');
  tab.leaveProjectCards('p', 'd');
  expect(tab.sessionsTabMode(P)).toBe('cards');

  m.showSession.mockClear();
  Reflect.set(app, 'cachedProjectTree', { projects: [P] });
  openSession('b');
  tab.leaveProjectCards('p', null);
  expect(m.showSession).toHaveBeenCalledWith('a');
  tab.leaveProjectCards('missing', null);
  Reflect.set(app, 'cachedProjectTree', null);
  tab.leaveProjectCards('p', null);
  expect(m.showSession).toHaveBeenCalledTimes(1);
  openSessions.set('lone', partly<TerminalEntry>({ session: sessionOf('a') }));
  tab.leaveProjectCards('p', 'lone');
  expect(m.showSession).toHaveBeenLastCalledWith('lone');
});

test('the bar is built once, first in the terminal area; never without the area or in another window', () => {
  setSessionWindowInfo({ sessionId: 'a' });
  tab.buildSessionsBar();
  expect(tab.sessionsTab.bar).toBeNull();
  setSessionWindowInfo(null);
  document.getElementById('terminal-area')?.remove();
  tab.buildSessionsBar();
  expect(tab.sessionsTab.bar).toBeNull();
  page();
  tab.buildSessionsBar();
  const bar = barOf();
  expect(bar.parentElement?.firstElementChild).toBe(bar);
  expect(bar.querySelectorAll('.ax-sort option').length).toBeGreaterThan(0);
  tab.buildSessionsBar();
  expect(document.querySelectorAll('#sessions-bar')).toHaveLength(1);
});

test("the bar's project is the selected one while the page is working, else none", () => {
  expect(tab.sessionsBarProject()).toBe(P);
  m.ui.working = false;
  expect(tab.sessionsBarProject()).toBeNull();
  m.ui.working = true;
  m.helpers.selectedProject.mockReturnValue(undefined);
  Object.assign(m.helpers, { selectedProject: undefined });
  expect(tab.sessionsBarProject()).toBeNull();
  Object.assign(m.helpers, { selectedProject: vi.fn().mockReturnValue(P) });
});

test("the session in focus's buttons go into the bar and back before the file browser's toggle", () => {
  tab.buildSessionsBar();
  const slot = must(barOf().querySelector<HTMLElement>('.ax-session-tools'));
  tab.placeSessionsBarButtons(true);
  expect([...slot.children].map((c) => c.id)).toEqual(['command-catalog-btn', 'prompt-improver-btn']);
  tab.placeSessionsBarButtons(true);
  expect(slot.children).toHaveLength(2);
  tab.placeSessionsBarButtons(false);
  const controls = must(document.getElementById('terminal-header-controls'));
  expect([...controls.children].map((c) => c.id)).toEqual(['command-catalog-btn', 'prompt-improver-btn', 'project-files-btn', 'terminal-stop-btn']);
  tab.placeSessionsBarButtons(false);
  expect(controls.children).toHaveLength(4);

  // A button missing, and no sibling to go before: it goes last.
  document.getElementById('prompt-improver-btn')?.remove();
  document.getElementById('project-files-btn')?.remove();
  document.getElementById('terminal-stop-btn')?.remove();
  tab.placeSessionsBarButtons(true);
  tab.placeSessionsBarButtons(false);
  expect([...controls.children].map((c) => c.id)).toEqual(['command-catalog-btn']);

  // Without a slot or the controls nothing moves.
  document.getElementById('terminal-header-controls')?.remove();
  tab.placeSessionsBarButtons(true);
  expect(slot.children).toHaveLength(0);
});
