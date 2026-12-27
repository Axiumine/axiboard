// SPDX-License-Identifier: GPL-3.0-only
// Copyright (C) 2026 Vincenzo Favara and Giovanni Manzoni
// <PrDetail>, the Checks tab (logs, Open in Actions, Details, re-runs, the poll while something runs),
// and when a pull request is painted again or held back (prdRepaint, prdRefresh, prFlushPending).
import { act } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';
import { PR_CHECKS_POLL_MS, prFlushPending, prdAfterPaint, prdRefresh, prdRepaint } from './detail';
import type { DetailCtx } from './detail';
import { pageHas } from './page-deps';
import { checksEntry, clickOn, editsOf, listPr, one, openDetail } from '../../../../testing/pull-requests-detail-coverage-kit';
import type { Opened } from '../../../../testing/pull-requests-detail-coverage-kit';
import { first, instance } from '../../../../testing/must';
import { unchecked } from '../../../../testing/stand-in';

let open: Opened | null = null;
afterEach(() => {
  open?.cleanup();
  open = null;
  document.body.innerHTML = '';
  vi.useRealTimers();
  vi.restoreAllMocks();
});

/** Lets the promises of what a click started, and the timers up to `ms`, run. */
const advance = (ms = 0): Promise<void> =>
  act(async () => {
    await vi.advanceTimersByTimeAsync(ms);
  });

const withExternal = (): Record<string, unknown>[] => [...unchecked<Record<string, unknown>[]>(checksEntry().list), { name: 'external', group: 'Other', bucket: 'pass', status: 'COMPLETED', actions: true, runId: 901, url: 'https://ci.example.com/run/1' }];

describe('Checks', () => {
  const checksOpen = (extra: Record<string, unknown> = {}): Opened => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return openDetail({
      tab: 'checks',
      checks: { ...checksEntry(), list: withExternal() },
      api: { getPullRequestJobLog: { ok: true, text: 'step 1\nstep 2' }, editPullRequest: { ok: true, message: 'Started.' }, getPullRequestChecks: { ok: true, checks: [] }, ...extra },
    });
  };

  test("a job's log opens at its end, is read once, closes, and is read again when it failed", async () => {
    open = checksOpen();
    await clickOn(one('[data-act="check-log"][data-job="500"]'));
    await advance();
    expect(open.d.openLogs.has(500)).toBe(true);
    expect(open.api.getPullRequestJobLog).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { jobId: 500 });
    expect(one('.pr-log[data-log="500"]').textContent).toContain('step 2');
    expect(open.d.logsScrolled?.has(500)).toBe(true);
    await clickOn(one('[data-act="check-log"][data-job="500"]'));
    expect(open.d.openLogs.has(500)).toBe(false);
    await clickOn(one('[data-act="check-log"][data-job="500"]'));
    await advance();
    expect(open.api.getPullRequestJobLog).toHaveBeenCalledTimes(1);
    await clickOn(one('[data-act="check-log"][data-job="500"]'));
    open.d.logs.set(500, { error: 'expired' });
    await clickOn(one('[data-act="check-log"][data-job="500"]'));
    await advance();
    expect(open.api.getPullRequestJobLog).toHaveBeenCalledTimes(2);
  });

  test('Open in Actions goes to the run and the job; a check with no job id goes to the run alone', async () => {
    open = checksOpen();
    await clickOn(one('[data-act="check-actions"][data-job="500"]'));
    expect(open.seams.openActionsRun).toHaveBeenCalledWith(open.project, { repoPath: '/work/demo-repo', runId: 900, jobId: 500 });
    await clickOn(one('[data-act="check-actions"][data-run="901"]'));
    expect(open.seams.openActionsRun).toHaveBeenLastCalledWith(open.project, { repoPath: '/work/demo-repo', runId: 901, jobId: null });
  });

  test("a page without the Actions view has no Open in Actions; Details opens the check's page", async () => {
    open = checksOpen();
    pageHas.openActionsRun = false;
    open.rerender();
    expect(document.querySelector('[data-act="check-actions"]')).toBeNull();
    await clickOn(one('[data-act="check-details"][data-url="https://ci.example.com/run/1"]'));
    expect(open.api.openExternal).toHaveBeenCalledWith('https://ci.example.com/run/1');
  });

  test('Re-run failed jobs and Re-run ask GitHub, and the checks are read again 3 seconds later', async () => {
    open = checksOpen();
    await clickOn(one('[data-act="rerun-failed"]'));
    await clickOn(one('[data-act="rerun-job"][data-job="500"]'));
    expect(editsOf(open)).toEqual([
      { kind: 'rerun', runId: 900, failedOnly: true },
      { kind: 'rerun-job', jobId: 500 },
    ]);
    expect(open.state.notice).toEqual({ kind: 'ok', text: 'Started.' });
    expect(open.api.getPullRequestChecks).not.toHaveBeenCalled();
    await advance(3000);
    expect(open.api.getPullRequestChecks).toHaveBeenCalledTimes(2);
  });

  test('a refused re-run leaves its button usable', async () => {
    open = checksOpen({ editPullRequest: { ok: false, error: 'too old' } });
    await clickOn(one('[data-act="rerun-job"][data-job="500"]'));
    expect(open.state.notice).toEqual({ kind: 'error', text: 'too old' });
    expect(instance(one('[data-act="rerun-job"][data-job="500"]'), HTMLButtonElement).disabled).toBe(false);
  });

  test('checks that could not be read say so, and Retry reads them again', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    open = openDetail({ tab: 'checks', checks: { error: 'HTTP 502', loadedAt: Date.now() }, api: { getPullRequestChecks: { ok: true, checks: [] } } });
    await clickOn(one('[data-act="tab-retry"]'));
    await advance();
    expect(open.api.getPullRequestChecks).toHaveBeenCalledTimes(1);
  });
});

describe('the poll while something runs', () => {
  const running = (extra: Record<string, unknown> = {}): Opened => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    return openDetail({ tab: 'checks', checks: checksEntry(['pending', 'pass']), api: { getPullRequestChecks: { ok: true, checks: [] }, ...extra } });
  };

  test('the checks are read again every 15 seconds while one is pending, quietly, and stop when none is', async () => {
    open = running();
    expect(open.d.pollTimer).not.toBeNull();
    await advance(PR_CHECKS_POLL_MS - 1);
    expect(open.api.getPullRequestChecks).not.toHaveBeenCalled();
    await advance(1);
    expect(open.api.getPullRequestChecks).toHaveBeenCalledWith(open.project.id, '/work/demo-repo', { number: 7 });
    expect(open.d.pollTimer).toBeNull();
    await advance(PR_CHECKS_POLL_MS * 2);
    expect(open.api.getPullRequestChecks).toHaveBeenCalledTimes(1);
  });

  test('nothing is read when the tab changed, the pull request was closed in the list, or the view is not on screen', async () => {
    open = running();
    open.d.tab = 'commits';
    await advance(PR_CHECKS_POLL_MS);
    open.cleanup();
    open = running();
    open.data.expanded.delete(7);
    await advance(PR_CHECKS_POLL_MS);
    open.cleanup();
    open = running();
    open.body.remove();
    await advance(PR_CHECKS_POLL_MS);
    expect(open.api.getPullRequestChecks).not.toHaveBeenCalled();
  });

  test('a new paint, and the end of the tree, stop the poll', () => {
    open = running();
    const first = open.d.pollTimer;
    const { ctx } = open;
    act(() => {
      prdAfterPaint(ctx);
    });
    expect(open.d.pollTimer).not.toBe(first);
    open.cleanup();
    expect(open.d.pollTimer).toBeNull();
    open = null;
  });
});

describe('painting again', () => {
  const focus = (parent: Element, tag: string): HTMLElement => {
    const field = parent.appendChild(document.createElement(tag));
    field.focus();
    return field;
  };

  test('a repaint waits while a field of the detail has the focus, and goes when asked again after', () => {
    open = openDetail();
    const field = focus(open.detail, 'textarea');
    const paints = open.d.paint;
    prdRepaint(open.ctx);
    expect(open.d.pending).toBe(true);
    expect(open.d.paint).toBe(paints);
    field.blur();
    prdRepaint(open.ctx);
    expect(open.d.pending).toBe(false);
    expect(open.d.paint).toBe(paints + 1);
  });

  test('a context made without the row finds the detail on the page, or none', () => {
    open = openDetail();
    const { ctx } = open;
    const bare: DetailCtx = { project: ctx.project, state: ctx.state, repoPath: ctx.repoPath, pr: ctx.pr, data: ctx.data, d: ctx.d };
    const field = focus(open.detail, 'textarea');
    prdRepaint(bare);
    expect(open.d.pending).toBe(true);
    field.blur();
    open.body.remove();
    prdRepaint(bare);
    expect(open.d.pending).toBe(false);
  });

  test('a refresh does nothing when the repository was read again, is not shown, or the row is closed or gone', () => {
    open = openDetail();
    const paints = open.d.paint;
    const { ctx, state, data } = open;
    state.repos.set('/work/demo-repo', { ...data });
    prdRefresh(ctx);
    state.repos.set('/work/demo-repo', data);
    state.repositories = [{ path: '/work/other' }];
    state.selectedRepo = '/work/other';
    prdRefresh(ctx);
    state.repositories = [{ path: '/work/demo-repo' }];
    state.selectedRepo = '/work/demo-repo';
    data.expanded.delete(7);
    prdRefresh(ctx);
    data.expanded.add(7);
    open.detail.parentElement?.remove();
    prdRefresh(ctx);
    expect(open.d.paint).toBe(paints);
  });

  test('a refresh paints with the pull request given when the list no longer has it', () => {
    open = openDetail();
    unchecked<{ items: unknown[] }>(open.data.open).items = [];
    const paints = open.d.paint;
    const { ctx } = open;
    act(() => {
      prdRefresh({ ...ctx, pr: listPr({ changedFiles: 6 }) });
    });
    expect(open.d.paint).toBe(paints + 1);
    expect(one('[data-tab="files"]').textContent).toContain('6');
  });
});

describe('what waited for the focus', () => {
  test("nothing is done without the page's body or a repository", () => {
    open = openDetail();
    const { project, state } = open;
    open.d.pending = true;
    open.body.remove();
    prFlushPending(project, state);
    expect(open.d.pending).toBe(true);
    document.body.appendChild(open.body);
    state.repositories = [];
    prFlushPending(project, state);
    expect(open.d.pending).toBe(true);
  });

  test('a repository that kept no detail has nothing to paint', () => {
    open = openDetail();
    const { project, state, data } = open;
    unchecked<{ detail?: unknown }>(data).detail = undefined;
    expect(() => prFlushPending(project, state)).not.toThrow();
    expect(data.listPending).toBe(false);
  });

  test('the list waits for the focus to leave it, and is painted when it has', () => {
    open = openDetail();
    const { project, state, data } = open;
    data.listPending = true;
    const field = instance(open.body.querySelector('#pr-list')?.appendChild(document.createElement('input')), HTMLInputElement);
    field.focus();
    prFlushPending(project, state);
    expect(data.listPending).toBe(true);
    field.blur();
    prFlushPending(project, state);
    expect(data.listPending).toBe(false);
  });

  test('a detail that waited is painted, unless its pull request or row is gone or a field of it has the focus', () => {
    open = openDetail();
    const { project, state, data, d } = open;
    d.pending = true;
    data.detail.set(8, { ...d, pending: true, paint: 0 });
    data.detail.set(9, { ...d, pending: true, paint: 0 });
    data.detail.set(10, { ...d, pending: false, paint: 0 });
    unchecked<{ items: unknown[] }>(data.open).items = [listPr(), listPr({ number: 9 }), listPr({ number: 10 })];
    const list = first(open.body, '#pr-list');
    const row9 = list.appendChild(document.createElement('div'));
    row9.className = 'pr-item';
    row9.setAttribute('data-pr', '9');
    const detail9 = row9.appendChild(document.createElement('div'));
    detail9.className = 'pr-detail';
    detail9.appendChild(document.createElement('textarea')).focus();
    act(() => {
      prFlushPending(project, state);
    });
    expect(d.pending).toBe(false);
    expect(data.detail.get(8)?.pending).toBe(true);
    expect(data.detail.get(9)?.pending).toBe(true);
    expect(data.detail.get(10)?.pending).toBe(false);
  });
});
