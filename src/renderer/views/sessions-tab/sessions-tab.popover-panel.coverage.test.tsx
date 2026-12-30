// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The "Filter & view" popover finds the box of the overview's panel by its class when the box did not hand itself over.
import { fireEvent } from '@testing-library/react';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { m, btn, openSession, resetWorld } from './sessions-tab.scenarios';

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
// A popover whose box never calls its ref.
vi.mock('./SessionsBar', async (importOriginal) => ({
  ...(await importOriginal<typeof import('./SessionsBar')>()),
  SessionsViewPopover: () => <div className="ovp-in-bar" />,
}));

import * as tab from './sessions-tab';
import { app } from '../../app/shell/state';
import { wireSessions } from '../../app/wire/sessions';

wireSessions();

beforeEach(() => {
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
});

test('the panel goes into the box found by its class', () => {
  fireEvent.click(btn('.ax-view'));
  expect(m.panel.showIn).toHaveBeenCalledWith(document.querySelector('.ax-view-popover .ovp-in-bar'));
  expect(tab.sessionsTab.viewPopover?.panel).toBe(document.querySelector('.ovp-in-bar'));
});
