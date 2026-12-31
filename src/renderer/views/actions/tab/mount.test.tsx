// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// renderProjectActionsTab and openActionsRun as the Git tab calls them, in
// StrictMode (mountIsland wraps every island in it): the tab starts once.
import '../../../../../testing/pull-requests-page-setup';
import { afterEach, beforeEach, expect, test, vi } from 'vitest';
import { act } from 'react';
import { partly } from '../../../../../testing/stand-in';
import { fieldsOf } from '../../../../common/unknown-values';
import type { WindowApi } from '../../../../common/ipc/types';
import { unmountIsland } from '../../../app/mount';
import { actTabState, actRepoData, resetActionsTabState } from './controller';
import { ACTIONS_BODY_CLASS, openActionsRun, renderProjectActionsTab } from './mount';
import type { TabState } from './types';

type W = Record<string, unknown>;
const w = (): W => fieldsOf(window);
const project = { id: 'pm', root: '/home/user/demo-shop', folders: [{ path: '/home/user/demo-shop' }] };

let body: HTMLElement;
const calls: string[] = [];

beforeEach(() => {
  fieldsOf(globalThis).IS_REACT_ACT_ENVIRONMENT = true;
  calls.length = 0;
  body = document.createElement('div');
  document.body.appendChild(body);
  const answer =
    (name: string, value: unknown) =>
    (...args: unknown[]) => {
      calls.push(`${name} ${JSON.stringify(args.slice(2))}`);
      return Promise.resolve(value);
    };
  window.api = partly<WindowApi>({
    getActionsWorkflows: answer('workflows', { ok: true, workflows: [], lockfile: false, repo: { nameWithOwner: 'acme/widgets', host: 'github.com', owner: 'acme', repo: 'widgets', canWrite: true, isAdmin: false } }),
    getActionsRuns: answer('runs', { ok: true, total: 0, runs: [] }),
  });
  w().prLoadRepositories = (_project: unknown, state: TabState) => {
    calls.push('repositories');
    state.repositories = [{ path: '/home/user/demo-shop' }];
    return Promise.resolve();
  };
});

afterEach(() => {
  unmountIsland(body);
  body.remove();
  resetActionsTabState();
  delete w().prLoadRepositories;
  delete w().setProjectGitView;
  delete w().renderProjectGitWorkspace;
});

const settle = () =>
  act(async () => {
    for (let i = 0; i < 5; i++) await new Promise((resolve) => setTimeout(resolve, 0));
  });

test('draws the tab into the body and reads each thing once, though StrictMode runs the effect twice', async () => {
  await act(() => {
    renderProjectActionsTab(project, body);
    return Promise.resolve();
  });
  expect(body.className).toBe(ACTIONS_BODY_CLASS);
  await settle();
  expect(body.querySelector('#act-summary')?.textContent).toBe('acme/widgets · 0 workflows');
  expect(body.querySelector('.act-empty-list')?.textContent).toBe('There are no workflow runs yet.');
  expect(calls.filter((c) => c === 'repositories')).toHaveLength(1);
  expect(calls.filter((c) => c.startsWith('workflows'))).toHaveLength(1);
  expect(calls.filter((c) => c.startsWith('runs'))).toHaveLength(1);
});

test('says so when no folder is attached', async () => {
  delete w().prLoadRepositories;
  await act(() => {
    renderProjectActionsTab(project, body);
    return Promise.resolve();
  });
  await settle();
  expect(body.textContent).toContain('No folders attached');
});

test('openActionsRun puts the run on the tab, then shows the Actions view of the Git tab', () => {
  const setView = vi.fn();
  const render = vi.fn();
  w().setProjectGitView = setView;
  w().renderProjectGitWorkspace = render;
  const workspace = document.createElement('div');
  workspace.className = 'git-workspace-body';
  document.body.appendChild(workspace);
  openActionsRun(project, { repoPath: '/home/user/demo-shop', runId: '900', jobId: '7' });
  workspace.remove();
  const state = actTabState(project.id);
  expect(state.selectedRepo).toBe('/home/user/demo-shop');
  const data = state.repos.get('/home/user/demo-shop');
  expect(data?.page).toEqual({ kind: 'job', runId: 900, jobId: 7, attempt: null });
  expect(data?.stack).toEqual([actRepoData().page]);
  expect(setView).toHaveBeenCalledWith(project, 'actions');
  expect(render).toHaveBeenCalledWith(project, workspace);
  openActionsRun(null, { runId: 1 });
  expect(setView).toHaveBeenCalledTimes(1);
});
