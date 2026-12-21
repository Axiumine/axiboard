// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The numbers the shell tells the sidebar's icons (views/sidebar/tab-figures.ts),
// from what it reads for the status bar and the lists.
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { tabFigures } from '../../views/sidebar/tab-figures';
import { updateRunningIndicators } from './running';
import { app } from './state';
import { refreshResourceStatus, renderDefaultStatus } from './status-bar';
import { statusBarView } from './StatusBar';

// The projects' rows follow the running sessions, too: not here.
vi.mock('../../views/projects/helpers-island', async (original) => ({
  ...await original<typeof import('../../views/projects/helpers-island')>(),
  projectHelpers: () => ({ updateProjectStatusDots: () => undefined }),
}));

const GB = 1024 ** 3;
const api = {
  getProcessUsage: vi.fn((): Promise<unknown> => Promise.resolve({ totalMemBytes: 64 * GB, app: { rssBytes: 12 * GB }, owners: [] })),
  getSidebarCounts: vi.fn(() => Promise.resolve({ plans: 48, openedFiles: ['/a.md'] })),
};

beforeEach(() => {
  (window as unknown as { api: unknown }).api = api;
  document.body.innerHTML = '<div id="status-bar-resources"></div>';
});

afterEach(() => {
  app.cachedProjectTreeAll = { projects: [] };
  app.activePtyIds = new Set();
  tabFigures.set({});
  document.body.innerHTML = '';
  vi.clearAllMocks();
});

test('Projects has the active projects, as the status bar counts them', () => {
  Object.assign(app, { cachedProjectTreeAll: { projects: [{ status: 'active' }, { status: 'done' }, { status: 'active' }] } });
  renderDefaultStatus();
  expect(tabFigures.get().projects).toBe('2');
  expect(statusBarView.get().info).toContain('2 projects');
});

test('Sessions has the ones that run', () => {
  app.activePtyIds = new Set(['a', 'b', 'c']);
  updateRunningIndicators();
  expect(tabFigures.get().sessions).toBe('3');
});

test("the status bar's measurement gives the Task Manager its share of the memory, and the plans and files are counted with it", async () => {
  await refreshResourceStatus();
  expect(tabFigures.get()).toEqual({ tasks: '19%', plans: '48', files: '1' });
  expect(api.getSidebarCounts).toHaveBeenCalledTimes(1);
});

test('a window with no status bar counts nothing', async () => {
  document.body.innerHTML = '';
  await refreshResourceStatus();
  expect(api.getSidebarCounts).not.toHaveBeenCalled();
  expect(tabFigures.get()).toEqual({});
});
