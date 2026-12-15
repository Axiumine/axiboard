// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// The Actions tab's controller on its own, against a canned window.api and stand-ins for the views it calls:
// starting and stopping, painting, the notice and the pages.
// Run: npx vitest run src/renderer/views/actions/tab/controller.coverage-b.test.tsx
import { describe, expect, test, vi } from 'vitest';
import { pageDeps } from '../page-deps';
import { ActionsTabController } from './controller';
import type { Repository } from './types';
import { REPO, controllerHarness, flush, project, repoInfo, started, workflow } from '../../../../../testing/actions-controller-harness';

const h = controllerHarness();

describe('the controller: start and stop', () => {
  test('reads the repositories, then paints and reads the workflows and the runs', async () => {
    vi.useFakeTimers();
    const ctl = new ActionsTabController(project());
    ctl.start();
    expect(ctl.ready).toBe(false);
    expect(h.loadRepositories).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.ready).toBe(true);
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
    expect(h.api.getActionsRuns).toHaveBeenCalledTimes(1);
    expect(ctl.summary).toBe('acme/demo-shop · 1 workflow');
    // A second start (StrictMode) finds the first one's.
    ctl.start();
    expect(h.loadRepositories).toHaveBeenCalledTimes(1);
    ctl.stop();
    expect(ctl.mounted).toBe(false);
    expect(ctl.state.timer).toBeNull();
  });

  test('takes the repository chosen in another Git view the first time: pulls, then history, then changes', () => {
    h.loadRepositories.mockImplementation(() => new Promise(() => {}));
    const first = new ActionsTabController(project());
    pageDeps.gitTabState = () => ({ selectedRepo: '/from/changes' });
    first.start();
    expect(first.state.selectedRepo).toBe('/from/changes');
    const second = new ActionsTabController(project());
    pageDeps.gitGraphState = () => ({ selectedRepo: '/from/history' });
    second.start();
    expect(second.state.selectedRepo).toBe('/from/history');
    const third = new ActionsTabController(project());
    pageDeps.prTabState = () => ({ selectedRepo: '/from/pulls' });
    third.start();
    expect(third.state.selectedRepo).toBe('/from/pulls');
    const chosen = new ActionsTabController(project());
    chosen.state.selectedRepo = '/mine';
    chosen.start();
    expect(chosen.state.selectedRepo).toBe('/mine');
  });

  test('a start that finds the repositories read draws at once, and one that finds them changed reads them again', async () => {
    vi.useFakeTimers();
    const same = new ActionsTabController(project());
    same.state.repositories = [{ path: REPO }];
    same.start();
    expect(same.ready).toBe(true);
    expect(h.loadRepositories).not.toHaveBeenCalled();
    expect(h.api.getActionsWorkflows).toHaveBeenCalledTimes(1);
    same.stop();
    const stale = new ActionsTabController(project());
    stale.state.repositories = [{ path: '/old/folder' }];
    stale.start();
    expect(stale.ready).toBe(false);
    expect(h.loadRepositories).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(stale.ready).toBe(true);
    stale.stop();
  });

  test('a list of repositories that goes away while the start looks at it is read again', async () => {
    vi.useFakeTimers();
    const ctl = new ActionsTabController(project());
    let value: Repository[] | null = [{ path: REPO }];
    let reads = 0;
    let assigned = false;
    // The first look finds the list, the next ones find it gone, until something is put there.
    Object.defineProperty(ctl.state, 'repositories', {
      configurable: true,
      get: () => (assigned || ++reads === 1 ? value : null),
      set: (next: Repository[] | null) => { value = next; assigned = true; },
    });
    ctl.start();
    expect(ctl.ready).toBe(false);
    expect(h.loadRepositories).toHaveBeenCalledTimes(1);
    await vi.advanceTimersByTimeAsync(0);
    expect(ctl.ready).toBe(true);
    ctl.stop();
  });

  test('a tab that went away before the repositories came back stays unready', async () => {
    const ctl = new ActionsTabController(project());
    ctl.start();
    ctl.stop();
    await flush();
    expect(ctl.ready).toBe(false);
    expect(h.api.getActionsWorkflows).not.toHaveBeenCalled();
  });

  test('release stops it unless a start follows at once', async () => {
    const ctl = started();
    ctl.release();
    ctl.start();
    await flush();
    expect(ctl.mounted).toBe(true);
    ctl.release();
    await flush();
    expect(ctl.mounted).toBe(false);
  });

  test('stop clears the timer that was set', () => {
    vi.useFakeTimers();
    const ctl = started();
    const tick = vi.fn();
    ctl.state.timer = setTimeout(tick, 100) as unknown as NonNullable<typeof ctl.state.timer>;
    ctl.stop();
    vi.advanceTimersByTime(200);
    expect(tick).not.toHaveBeenCalled();
  });
});

describe('the controller: painting', () => {
  test('paint keeps the selected repository and the summary', () => {
    const ctl = started([{ path: REPO }]);
    ctl.state.selectedRepo = null;
    ctl.state.sideOpen = true;
    ctl.paint();
    expect(ctl.state.selectedRepo).toBe(REPO);
    expect(ctl.sideDom).toBe(true);
    expect(ctl.summary).toBe('');
    ctl.state.repositories = null;
    const epoch = ctl.epoch;
    ctl.paint();
    expect(ctl.epoch).toBe(epoch + 1);
  });

  test('paintMain does nothing without a repository, and says what it reads', () => {
    const ctl = started();
    ctl.state.repositories = null;
    const epoch = ctl.epoch;
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch);
    ctl.state.repositories = [{ path: REPO }];
    ctl.repoData(REPO).workflows.loading = true;
    ctl.paintMain();
    expect(ctl.summary).toBe('Reading workflows…');
    expect(ctl.epoch).toBe(epoch + 1);
  });

  test('a list that is being typed in is not repainted, unless forced', () => {
    const ctl = started();
    document.body.innerHTML = '<div id="act-main"><input id="act-query"><div id="act-runs-list"></div></div>';
    (document.getElementById('act-query') as HTMLInputElement).focus();
    const epoch = ctl.epoch;
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch);
    ctl.paintMain({ force: true });
    expect(ctl.epoch).toBe(epoch + 1);
    // Another page, or a field outside the page area, repaints as usual.
    ctl.repoData(REPO).page = { kind: 'caches' };
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch + 2);
    ctl.repoData(REPO).page = { kind: 'runs', workflowId: null };
    document.body.innerHTML = '<div id="act-main"></div><input id="act-query">';
    (document.getElementById('act-query') as HTMLInputElement).focus();
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch + 3);
    document.body.innerHTML = '<div id="act-main"><input id="act-query"></div>';
    (document.getElementById('act-query') as HTMLInputElement).focus();
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch + 4);
  });

  test('paintMain and schedule cope with a window that has no document', () => {
    const ctl = started();
    vi.stubGlobal('document', undefined);
    const epoch = ctl.epoch;
    ctl.paintMain();
    expect(ctl.epoch).toBe(epoch + 1);
    vi.unstubAllGlobals();
    vi.useFakeTimers();
    vi.stubGlobal('document', {});
    ctl.schedule();
    expect(ctl.state.timer).not.toBeNull();
    vi.unstubAllGlobals();
  });

  test('the summary names one workflow in the singular and the rest in the plural', () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    expect(ctl.summaryText(data)).toBe('');
    data.repo = repoInfo;
    expect(ctl.summaryText(data)).toBe('acme/demo-shop · 0 workflows');
    data.workflows.data = { workflows: [workflow()], lockfile: false };
    expect(ctl.summaryText(data)).toBe('acme/demo-shop · 1 workflow');
  });
});

describe('the controller: the notice', () => {
  test('an old notice is dropped, a new one is kept', () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date('2026-12-07T10:00:00Z'));
    const ctl = started();
    ctl.dropOldNotice();
    ctl.setNotice({ kind: 'ok', text: 'Done' });
    ctl.dropOldNotice();
    expect(ctl.state.notice).not.toBeNull();
    vi.advanceTimersByTime(1600);
    ctl.dropOldNotice();
    expect(ctl.state.notice).toBeNull();
    ctl.state.notice = { kind: 'ok', text: 'No time' };
    ctl.state.noticeAt = undefined;
    ctl.dropOldNotice();
    expect(ctl.state.notice).toBeNull();
  });
});

describe('the controller: the pages', () => {
  test('go puts the page on the stack, or replaces it, and keeps at most 30', () => {
    const ctl = started();
    ctl.go({ kind: 'caches' });
    const data = ctl.repoData(REPO);
    expect(data.stack).toEqual([{ kind: 'runs', workflowId: null }]);
    expect(data.page).toEqual({ kind: 'caches' });
    ctl.go({ kind: 'runners' }, { replace: true });
    expect(data.stack).toHaveLength(1);
    for (let i = 0; i < 35; i++) ctl.go({ kind: 'runs', workflowId: i, pageNo: 2 });
    expect(data.stack).toHaveLength(30);
    expect(data.pageNo).toBe(2);
    ctl.go({ kind: 'runs', workflowId: null });
    expect(data.pageNo).toBe(1);
    expect(ctl.state.sideOpen).toBe(false);
  });

  test('go and back do nothing without a repository', () => {
    const ctl = started();
    ctl.state.repositories = [];
    ctl.go({ kind: 'caches' });
    ctl.back();
    expect(ctl.current()).toBeNull();
  });

  test('back returns to the page before, or to the runs when there is none', () => {
    const ctl = started();
    const data = ctl.repoData(REPO);
    ctl.go({ kind: 'runs', workflowId: 12, pageNo: 4 });
    ctl.go({ kind: 'caches' });
    ctl.back();
    expect(data.page).toEqual({ kind: 'runs', workflowId: 12, pageNo: 4 });
    expect(data.pageNo).toBe(4);
    ctl.back();
    expect(data.page).toEqual({ kind: 'runs', workflowId: null });
    ctl.back();
    expect(data.page).toEqual({ kind: 'runs', workflowId: null });
    ctl.go({ kind: 'runs', workflowId: 5 });
    ctl.go({ kind: 'runners' });
    ctl.back();
    expect(data.pageNo).toBe(1);
  });
});

