// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Filter & view" popover of the Cards: it opens under its button with the overview's panel, closes on a press outside or
// Escape and marks its button while it is open. The neighbours are stand-ins (sessions-tab.scenarios.ts).
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { m, barOf, btn, openSession, resetWorld } from './sessions-tab.scenarios';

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
import { must } from '../../../../testing/must';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

beforeEach(() => {
  vi.useFakeTimers();
  resetWorld(tab.sessionsTab);
  openSession('a');
  app.activeSessionId = 'a';
  m.overview.open = true;
  m.overview.scope = 'p';
  tab.syncSessionsBar();
});

afterEach(() => {
  tab.closeSessionsViewPopover();
  document.body.innerHTML = '';
  vi.useRealTimers();
});

const pop = (): HTMLElement | null => document.querySelector('.ax-view-popover');
const open = (): void => {
  fireEvent.click(btn('.ax-view'));
  vi.advanceTimersByTime(1);
};

test("the button opens the popover with the overview's panel and marks itself open; a second press closes it", () => {
  open();
  expect(pop()?.getAttribute('role')).toBe('dialog');
  expect(pop()?.getAttribute('aria-label')).toBe('Filter and view');
  expect(m.panel.showIn).toHaveBeenCalledWith(pop()?.querySelector('.ovp-in-bar'));
  expect(pop()?.style.top).toBe('6px');
  expect(btn('.ax-view').getAttribute('aria-expanded')).toBe('true');
  expect(tab.sessionsTab.viewPopover?.anchor).toBe(btn('.ax-view'));

  fireEvent.click(btn('.ax-view'));
  expect(pop()).toBeNull();
  expect(m.panel.hideIn).toHaveBeenCalledTimes(1);
  expect(btn('.ax-view').getAttribute('aria-expanded')).toBe('false');
  expect(tab.sessionsTab.viewPopover).toBeNull();
});

test("a page without the overview's panel opens no popover", () => {
  m.panel.hasPanel = false;
  fireEvent.click(btn('.ax-view'));
  expect(pop()).toBeNull();
  expect(tab.sessionsTab.viewPopover).toBeNull();
});

test('a press outside closes it; one inside, on its button or on a menu the panel opened does not', () => {
  open();
  fireEvent.mouseDown(must(pop()?.querySelector<HTMLElement>('.ovp-in-bar')));
  fireEvent.mouseDown(btn('.ax-view'));
  const menu = document.createElement('div');
  menu.className = 'context-menu';
  document.body.appendChild(menu);
  fireEvent.mouseDown(menu);
  expect(pop()).not.toBeNull();
  fireEvent.mouseDown(document.body);
  expect(pop()).toBeNull();
  // The listeners went with it: another press finds nothing open.
  tab.onSessionsViewOutside(new Event('mousedown'));
  expect(tab.sessionsTab.viewPopover).toBeNull();
});

test('a press that has no target outside closes it too', () => {
  open();
  tab.onSessionsViewOutside(new Event('mousedown'));
  expect(pop()).toBeNull();
});

test('Escape closes it and gives the focus back to its button; another key does not', () => {
  open();
  fireEvent.keyDown(document, { key: 'a' });
  expect(pop()).not.toBeNull();
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(pop()).toBeNull();
  expect(document.activeElement).toBe(btn('.ax-view'));
  tab.onSessionsViewKey(new KeyboardEvent('keydown', { key: 'Escape' }));
  expect(tab.sessionsTab.viewPopover).toBeNull();
});

test('a popover closed before its listeners were added never gets them', () => {
  fireEvent.click(btn('.ax-view'));
  tab.closeSessionsViewPopover();
  vi.advanceTimersByTime(1);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(pop()).toBeNull();
  expect(m.panel.hideIn).toHaveBeenCalledTimes(1);
});

test('opening again replaces the listeners of the one before', () => {
  open();
  const first = tab.sessionsTab.viewPopover?.pop;
  tab.closeSessionsViewPopover();
  open();
  expect(tab.sessionsTab.viewPopover?.pop).not.toBe(first);
  fireEvent.keyDown(document, { key: 'Escape' });
  expect(pop()).toBeNull();
});

test("a button that is not the bar's own is marked through its attributes", () => {
  const anchor = document.createElement('button');
  anchor.className = 'ax-view';
  document.body.appendChild(anchor);
  tab.toggleSessionsViewPopover(anchor);
  expect(anchor.getAttribute('aria-expanded')).toBe('true');
  expect(anchor.classList.contains('active')).toBe(true);
  tab.closeSessionsViewPopover();
  expect(anchor.getAttribute('aria-expanded')).toBe('false');
  expect(anchor.classList.contains('active')).toBe(false);

  const loose = document.createElement('button');
  tab.toggleSessionsViewPopover(loose);
  expect(loose.getAttribute('aria-expanded')).toBe('true');
  expect(barOf().querySelector('.ax-view')?.getAttribute('aria-expanded')).toBe('false');
});

test('leaving the cards closes the popover, and with no popover closing does nothing', () => {
  tab.closeSessionsViewPopover();
  open();
  m.overview.open = false;
  tab.refreshSessionsBar();
  expect(pop()).toBeNull();
});

test('the popover keeps inside the window: its left edge, its height', () => {
  const rect = vi.spyOn(btn('.ax-view'), 'getBoundingClientRect').mockReturnValue({ left: 5000, bottom: 40, top: 20, right: 5100, width: 100, height: 20, x: 5000, y: 20, toJSON: () => ({}) });
  open();
  expect(pop()?.style.top).toBe('46px');
  expect(pop()?.style.left).toBe(`${Math.max(8, window.innerWidth - 8)}px`);
  expect(pop()?.style.maxHeight).toBe(`${Math.max(200, Math.round(window.innerHeight - 40 - 24))}px`);
  rect.mockRestore();
});

test('a popover in a document with no window is placed against this window', () => {
  Object.defineProperty(document, 'defaultView', { value: null, configurable: true });
  try {
    tab.toggleSessionsViewPopover(btn('.ax-view'));
  } finally {
    Reflect.deleteProperty(document, 'defaultView');
  }
  expect(pop()?.style.top).toBe('6px');
  expect(pop()?.style.left).toBe('8px');
});
