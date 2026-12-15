// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// Where the Actions tab is drawn and how a run is opened in it: one body per project, the old one retired when the
// Git workspace draws itself again; a run or a job put on the page of the repository chosen, or the one selected.
// Run: npx vitest run src/renderer/views/actions/tab/mount.coverage.test.tsx
import { act } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, test, vi } from 'vitest';
import { installKit } from '../../../../../testing/actions-coverage-kit';
import type { Kit } from '../../../../../testing/actions-coverage-kit';
import { unmountIsland } from '../../../app/mount';
import { pageDeps } from '../page-deps';
import { actTabState, resetActionsTabState } from './controller';
import { openActionsRun, renderProjectActionsTab } from './mount';

const project = (id: string) => ({ id, name: id, root: '/home/user/demo', folders: [{ path: '/home/user/demo' }] });
const results = {
  getActionsWorkflows: { ok: true, workflows: [], lockfile: false, repo: { nameWithOwner: 'a/b', host: 'github.com', owner: 'a', repo: 'b', canWrite: false, isAdmin: false } },
  getActionsRuns: { ok: true, total: 0, runs: [] },
};
let kit: Kit;
const bodies: HTMLElement[] = [];
const body = () => {
  const el = document.createElement('div');
  document.body.appendChild(el);
  bodies.push(el);
  return el;
};
const settle = () => act(async () => { for (let i = 0; i < 5; i++) await new Promise((resolve) => { setTimeout(resolve, 0); }); });

beforeEach(() => { kit = installKit(project('p-a'), results); });
afterEach(() => {
  for (const el of bodies.splice(0)) { unmountIsland(el); el.remove(); }
  resetActionsTabState();
  kit.restore();
  vi.unstubAllGlobals();
});

describe('renderProjectActionsTab', () => {
  test('drawing into the same body again keeps it, and a body that left the page is retired when its project draws again', async () => {
    const first = body();
    act(() => { renderProjectActionsTab(project('p-a'), first); });
    act(() => { renderProjectActionsTab(project('p-a'), first); });
    await settle();
    expect(first.querySelector('#act-summary')).not.toBeNull();
    // Another project in another body: the first body is still on the page, so it stays.
    const second = body();
    act(() => { renderProjectActionsTab(project('p-b'), second); });
    await settle();
    expect(first.querySelector('#act-summary')).not.toBeNull();
    expect(second.querySelector('#act-summary')).not.toBeNull();
    // The first project draws into a new body: its old body is retired, the other project's stays.
    const third = body();
    act(() => { renderProjectActionsTab(project('p-a'), third); });
    await settle();
    expect(first.querySelector('#act-summary')).toBeNull();
    expect(third.querySelector('#act-summary')).not.toBeNull();
    // A body that is off the page is retired when another project draws.
    third.remove();
    act(() => { renderProjectActionsTab(project('p-b'), second); });
    expect(third.querySelector('#act-summary')).toBeNull();
  });
});

describe('openActionsRun', () => {
  const setView = vi.fn();
  const render = vi.fn();
  beforeEach(() => {
    setView.mockClear();
    render.mockClear();
    Object.assign(pageDeps, { setProjectGitView: setView, renderProjectGitWorkspace: render });
  });

  test('puts a run on the page of the selected repository when none is named', () => {
    const state = actTabState('p-run');
    state.selectedRepo = '/home/user/chosen';
    openActionsRun(project('p-run'), { runId: '12' });
    expect(state.repos.get('/home/user/chosen')?.page).toEqual({ kind: 'run', runId: 12, attempt: null, tab: 'summary' });
    expect(setView).toHaveBeenCalledWith(expect.objectContaining({ id: 'p-run' }), 'actions');
    // No Git workspace on the page: nothing is drawn.
    expect(render).not.toHaveBeenCalled();
  });

  test('puts a run with an attempt on the repository named, and draws the workspace that is there', () => {
    const workspace = document.createElement('div');
    workspace.className = 'git-workspace-body';
    document.body.appendChild(workspace);
    openActionsRun(project('p-attempt'), { repoPath: '/home/user/named', runId: 5, attempt: 2 });
    workspace.remove();
    const state = actTabState('p-attempt');
    expect(state.selectedRepo).toBe('/home/user/named');
    expect(state.repos.get('/home/user/named')?.page).toEqual({ kind: 'run', runId: 5, attempt: 2, tab: 'summary' });
    expect(render).toHaveBeenCalledTimes(1);
  });

  test('with no repository at all it only shows the Actions view', () => {
    openActionsRun(project('p-none'), { runId: 5 });
    expect(actTabState('p-none').repos.size).toBe(0);
    expect(setView).toHaveBeenCalledTimes(1);
  });

  test('without a document there is no workspace to draw', () => {
    vi.stubGlobal('document', undefined);
    openActionsRun(project('p-nodoc'), { runId: 5 });
    expect(render).not.toHaveBeenCalled();
    expect(setView).toHaveBeenCalledTimes(1);
  });

  test('a call with no project or no run does nothing', () => {
    openActionsRun(null, { runId: 5 });
    openActionsRun(project('p-x'), {});
    openActionsRun(project('p-x'));
    expect(setView).not.toHaveBeenCalled();
  });
});
